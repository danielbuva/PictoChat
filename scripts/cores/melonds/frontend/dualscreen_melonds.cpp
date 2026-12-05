/*
    PictureChat web frontend for the melonDS core.
    Copyright 2026 PictoChat contributors.

    This file is part of a derivative work of melonDS and is distributed under
    the GNU General Public License, version 3 or (at your option) any later
    version. See COPYING next to the built core.

    It replaces melonDS's Qt/SDL frontend with a small C ABI that the browser
    calls from JavaScript (client/src/emu/melonds/). Single-threaded: no
    pthreads, so no SharedArrayBuffer / cross-origin isolation is required.
*/

#include <emscripten/emscripten.h>

#include <cstdarg>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <memory>
#include <string>

#include "Args.h"
#include "FreeBIOS.h"
#include "GPU.h"
#include "GPU_Soft.h"
#include "NDS.h"
#include "NDSCart.h"
#include "Platform.h"
#include "SPI_Firmware.h"
#include "SPU.h"

using namespace melonDS;

namespace
{
std::unique_ptr<NDS> nds;
int sampleRate = 48000;

// BIOS/firmware supplied by the user (optional). Empty = FreeBIOS + generated firmware.
std::unique_ptr<ARM9BIOSImage> userArm9;
std::unique_ptr<ARM7BIOSImage> userArm7;
std::unique_ptr<u8[]> userFirmware;
u32 userFirmwareLen = 0;

// Battery save mirror: the core reports writes via Platform::WriteNDSSave.
std::unique_ptr<u8[]> saveBuf;
u32 saveLen = 0;
bool saveDirty = false;

// Output: top then bottom, RGBA8888, 256x384.
alignas(16) u32 frameRGBA[256 * 384];
bool threaded3D = false;

void convert(const u32* src, u32* dst)
{
    // melonDS soft renderer: 0xAARRGGBB (little-endian BGRA). Canvas wants RGBA.
    for (int i = 0; i < 256 * 192; i++)
    {
        u32 p = src[i];
        dst[i] = 0xFF000000u | ((p & 0xFF) << 16) | (p & 0xFF00) | ((p >> 16) & 0xFF);
    }
}
} // namespace

extern "C" {

EMSCRIPTEN_KEEPALIVE int pc_init(int rate)
{
    sampleRate = rate > 0 ? rate : 48000;
    return 0;
}

EMSCRIPTEN_KEEPALIVE void* pc_malloc(int n) { return malloc(n); }
EMSCRIPTEN_KEEPALIVE void pc_free(void* p) { free(p); }

/// Optional user BIOS/firmware. Pass null/0 to clear. Returns 0 on success.
EMSCRIPTEN_KEEPALIVE int pc_set_bios(const u8* arm9, int n9, const u8* arm7, int n7, const u8* fw, int nfw)
{
    userArm9.reset();
    userArm7.reset();
    userFirmware.reset();
    userFirmwareLen = 0;
    if (arm9 && n9 == (int)ARM9BIOSSize)
    {
        userArm9 = std::make_unique<ARM9BIOSImage>();
        memcpy(userArm9->data(), arm9, n9);
    }
    if (arm7 && n7 == (int)ARM7BIOSSize)
    {
        userArm7 = std::make_unique<ARM7BIOSImage>();
        memcpy(userArm7->data(), arm7, n7);
    }
    if (fw && nfw > 0)
    {
        userFirmware = std::make_unique<u8[]>(nfw);
        memcpy(userFirmware.get(), fw, nfw);
        userFirmwareLen = nfw;
    }
    return 0;
}

EMSCRIPTEN_KEEPALIVE void pc_set_threaded_3d(int on) { threaded3D = on != 0; }

/// Loads a ROM (copied) with an optional save, then boots it directly.
/// Returns 0 on success, negative on failure.
EMSCRIPTEN_KEEPALIVE int pc_load_rom(const u8* rom, int romLen, const u8* save, int saveLength)
{
    nds.reset();
    saveBuf.reset();
    saveLen = 0;
    saveDirty = false;

    NDSArgs args {};
    if (userArm9 && userArm7)
    {
        args.ARM9BIOS = std::make_unique<ARM9BIOSImage>(*userArm9);
        args.ARM7BIOS = std::make_unique<ARM7BIOSImage>(*userArm7);
    }
    if (userFirmware)
        args.Firmware = Firmware(userFirmware.get(), userFirmwareLen);
    args.JIT = std::nullopt;
    args.OutputSampleRate = sampleRate;
    args.Interpolation = AudioInterpolation::None;

    nds = std::make_unique<NDS>(std::move(args), nullptr);
    nds->SetRenderer(std::make_unique<SoftRenderer>(*nds));
    RendererSettings rs {1, threaded3D, false, false};
    nds->GetRenderer().SetRenderSettings(rs);

    std::unique_ptr<u8[]> sram;
    if (save && saveLength > 0)
    {
        sram = std::make_unique<u8[]>(saveLength);
        memcpy(sram.get(), save, saveLength);
    }
    NDSCart::NDSCartArgs cartargs {};
    cartargs.SRAM = std::move(sram);
    cartargs.SRAMLength = save ? (u32)saveLength : 0;

    auto cart = NDSCart::ParseROM(rom, (u32)romLen, nullptr, std::move(cartargs));
    if (!cart)
        return -1;
    nds->SetNDSCart(std::move(cart));
    nds->Reset();
    // Always direct-boot: no firmware menu, works with FreeBIOS.
    nds->SetupDirectBoot("game.nds");
    nds->Start();

    // Seed the save mirror with the cart's (possibly empty) save memory.
    if (u32 len = nds->GetNDSSaveLength())
    {
        saveBuf = std::make_unique<u8[]>(len);
        memcpy(saveBuf.get(), nds->GetNDSSave(), len);
        saveLen = len;
    }
    return 0;
}

EMSCRIPTEN_KEEPALIVE int pc_run_frame(int draw)
{
    if (!nds)
        return -1;
    nds->RunFrame();
    if (draw)
    {
        void* top = nullptr;
        void* bottom = nullptr;
        if (nds->GPU.GetFramebuffers(&top, &bottom) && top && bottom)
        {
            convert((const u32*)top, frameRGBA);
            convert((const u32*)bottom, frameRGBA + 256 * 192);
        }
    }
    return 0;
}

EMSCRIPTEN_KEEPALIVE u32* pc_framebuffer() { return frameRGBA; }

/// Reads up to `max` stereo frames of s16 audio into `out`. Returns frames read.
EMSCRIPTEN_KEEPALIVE int pc_audio(s16* out, int max)
{
    if (!nds)
        return 0;
    return nds->SPU.ReadOutput(out, max);
}

EMSCRIPTEN_KEEPALIVE int pc_audio_available()
{
    return nds ? nds->SPU.GetOutputSize() : 0;
}

/// keys: bit set = pressed, in DS KEYINPUT order (A B SEL START R L U D R L) + X(10) Y(11).
EMSCRIPTEN_KEEPALIVE void pc_set_input(u32 keys, int touching, int x, int y, int lidClosed)
{
    if (!nds)
        return;
    nds->SetKeyMask(~keys & 0xFFF);
    if (touching)
        nds->TouchScreen((u16)(x < 0 ? 0 : x > 255 ? 255 : x), (u16)(y < 0 ? 0 : y > 191 ? 191 : y));
    else
        nds->ReleaseScreen();
    if ((bool)lidClosed != nds->IsLidClosed())
        nds->SetLidClosed(lidClosed != 0);
}

EMSCRIPTEN_KEEPALIVE u8* pc_save_ptr() { return saveBuf.get(); }
EMSCRIPTEN_KEEPALIVE int pc_save_size() { return (int)saveLen; }
/// Returns 1 if the game wrote its save since the last call, and clears the flag.
EMSCRIPTEN_KEEPALIVE int pc_save_take_dirty()
{
    int d = saveDirty ? 1 : 0;
    saveDirty = false;
    return d;
}
EMSCRIPTEN_KEEPALIVE int pc_save_dirty() { return saveDirty ? 1 : 0; }

EMSCRIPTEN_KEEPALIVE void pc_unload()
{
    nds.reset();
}

} // extern "C"

// ---------------------------------------------------------------------------
// Platform implementation (melonDS/src/Platform.h)
// ---------------------------------------------------------------------------

namespace melonDS::Platform
{

void SignalStop(StopReason, void*) {}

struct FileHandle
{
    FILE* f;
};

static const char* modeString(FileMode mode)
{
    if (mode & FileMode::Append)
        return (mode & FileMode::Read) ? "a+b" : "ab";
    if ((mode & FileMode::ReadWrite) == FileMode::ReadWrite)
        return (mode & FileMode::Preserve) ? "r+b" : "w+b";
    if (mode & FileMode::Write)
        return "wb";
    return "rb";
}

std::string GetLocalFilePath(const std::string& filename) { return filename; }

FileHandle* OpenFile(const std::string& path, FileMode mode)
{
    if ((mode & FileMode::NoCreate) && !FileExists(path))
        return nullptr;
    FILE* f = fopen(path.c_str(), modeString(mode));
    if (!f)
        return nullptr;
    return new FileHandle{f};
}
FileHandle* OpenLocalFile(const std::string& path, FileMode mode) { return OpenFile(path, mode); }
bool FileExists(const std::string& name)
{
    FILE* f = fopen(name.c_str(), "rb");
    if (!f)
        return false;
    fclose(f);
    return true;
}
bool LocalFileExists(const std::string& name) { return FileExists(name); }
bool CheckFileWritable(const std::string&) { return true; }
bool CheckLocalFileWritable(const std::string&) { return true; }
bool CloseFile(FileHandle* file)
{
    if (!file)
        return false;
    fclose(file->f);
    delete file;
    return true;
}
bool IsEndOfFile(FileHandle* file) { return feof(file->f) != 0; }
bool FileReadLine(char* str, int count, FileHandle* file) { return fgets(str, count, file->f) != nullptr; }
u64 FilePosition(FileHandle* file) { return (u64)ftell(file->f); }
bool FileSeek(FileHandle* file, s64 offset, FileSeekOrigin origin)
{
    int o = origin == FileSeekOrigin::Start ? SEEK_SET : origin == FileSeekOrigin::Current ? SEEK_CUR : SEEK_END;
    return fseek(file->f, (long)offset, o) == 0;
}
void FileRewind(FileHandle* file) { rewind(file->f); }
u64 FileRead(void* data, u64 size, u64 count, FileHandle* file) { return fread(data, size, count, file->f); }
bool FileFlush(FileHandle* file) { return fflush(file->f) == 0; }
u64 FileWrite(const void* data, u64 size, u64 count, FileHandle* file) { return fwrite(data, size, count, file->f); }
u64 FileWriteFormatted(FileHandle* file, const char* fmt, ...)
{
    va_list args;
    va_start(args, fmt);
    int n = vfprintf(file->f, fmt, args);
    va_end(args);
    return n < 0 ? 0 : (u64)n;
}
u64 FileLength(FileHandle* file)
{
    long pos = ftell(file->f);
    fseek(file->f, 0, SEEK_END);
    long len = ftell(file->f);
    fseek(file->f, pos, SEEK_SET);
    return (u64)len;
}

void Log(LogLevel level, const char* fmt, ...)
{
#ifdef PC_VERBOSE
    va_list args;
    va_start(args, fmt);
    vfprintf(stderr, fmt, args);
    va_end(args);
#else
    if (level < LogLevel::Warn)
        return;
    va_list args;
    va_start(args, fmt);
    vfprintf(stderr, fmt, args);
    va_end(args);
#endif
}

// No threads in this build: the 3D renderer runs inline (Threaded = false).
struct Thread
{
};
Thread* Thread_Create(std::function<void()> func)
{
    func();
    return new Thread{};
}
void Thread_Free(Thread* thread) { delete thread; }
void Thread_Wait(Thread*) {}

struct Semaphore
{
    int count;
};
Semaphore* Semaphore_Create() { return new Semaphore{0}; }
void Semaphore_Free(Semaphore* sema) { delete sema; }
void Semaphore_Reset(Semaphore* sema) { sema->count = 0; }
void Semaphore_Wait(Semaphore* sema)
{
    if (sema->count > 0)
        sema->count--;
}
bool Semaphore_TryWait(Semaphore* sema, int)
{
    if (sema->count <= 0)
        return false;
    sema->count--;
    return true;
}
void Semaphore_Post(Semaphore* sema, int count) { sema->count += count; }

struct Mutex
{
};
Mutex* Mutex_Create() { return new Mutex{}; }
void Mutex_Free(Mutex* mutex) { delete mutex; }
void Mutex_Lock(Mutex*) {}
void Mutex_Unlock(Mutex*) {}
bool Mutex_TryLock(Mutex*) { return true; }

void Sleep(u64) {}
u64 GetMSCount() { return (u64)emscripten_get_now(); }
u64 GetUSCount() { return (u64)(emscripten_get_now() * 1000.0); }

void WriteNDSSave(const u8* savedata, u32 savelen, u32 writeoffset, u32 writelen, void*)
{
    if (!saveBuf || saveLen != savelen)
    {
        saveBuf = std::make_unique<u8[]>(savelen);
        saveLen = savelen;
        memcpy(saveBuf.get(), savedata, savelen);
    }
    else
    {
        u32 end = writeoffset + writelen;
        if (end > savelen)
        {
            memcpy(saveBuf.get() + writeoffset, savedata + writeoffset, savelen - writeoffset);
            memcpy(saveBuf.get(), savedata, end - savelen);
        }
        else
        {
            memcpy(saveBuf.get() + writeoffset, savedata + writeoffset, writelen);
        }
    }
    saveDirty = true;
}
void WriteGBASave(const u8*, u32, u32, u32, void*) {}
void WriteFirmware(const Firmware&, u32, u32, void*) {}
void WriteDateTime(int, int, int, int, int, int, void*) {}

void MP_Begin(void*) {}
void MP_End(void*) {}
int MP_SendPacket(u8*, int, u64, void*) { return 0; }
int MP_RecvPacket(u8*, u64*, void*) { return 0; }
int MP_SendCmd(u8*, int, u64, void*) { return 0; }
int MP_SendReply(u8*, int, u64, u16, void*) { return 0; }
int MP_SendAck(u8*, int, u64, void*) { return 0; }
int MP_RecvHostPacket(u8*, u64*, void*) { return 0; }
u16 MP_RecvReplies(u8*, u64, u16, void*) { return 0; }
int Net_SendPacket(u8*, int, void*) { return 0; }
int Net_RecvPacket(u8*, void*) { return 0; }

void Camera_Start(int, void*) {}
void Camera_Stop(int, void*) {}
void Camera_CaptureFrame(int, u32* frame, int width, int height, bool, void*) { memset(frame, 0, width * height * 4); }
void Mic_Start(void*) {}
void Mic_Stop(void*) {}
int Mic_ReadInput(s16*, int, void*) { return 0; }

AACDecoder* AAC_Init() { return nullptr; }
void AAC_DeInit(AACDecoder*) {}
bool AAC_Configure(AACDecoder*, int, int) { return false; }
bool AAC_DecodeFrame(AACDecoder*, const void*, int, void*, int) { return false; }

bool Addon_KeyDown(KeyType, void*) { return false; }
void Addon_RumbleStart(u32, void*) {}
void Addon_RumbleStop(void*) {}
float Addon_MotionQuery(MotionQueryType, void*) { return 0.f; }

DynamicLibrary* DynamicLibrary_Load(const char*) { return nullptr; }
void DynamicLibrary_Unload(DynamicLibrary*) {}
void* DynamicLibrary_LoadFunction(DynamicLibrary*, const char*) { return nullptr; }

} // namespace melonDS::Platform
