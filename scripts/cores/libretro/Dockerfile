# Benchmark-only WebAssembly builds of the libretro NDS cores that EmulatorJS
# ships (its forks of desmume2015, desmume and melonDS), linked with our
# minimal libretro shim instead of RetroArch. Not shipped in client/dist.
#   scripts/cores/libretro/build.sh
ARG EMSDK_TAG=4.0.10
FROM emscripten/emsdk:${EMSDK_TAG}
ARG DESMUME2015_COMMIT=b4ae0af744cf8f7895f3586ece449f876f3142e6
ARG DESMUME_COMMIT=c6317a446c3146ee30efe55a5c0763975a100ce7
ARG MELONDS_COMMIT=18a057d372783b42d7e297b8731f3c3d673cdcab
RUN set -e; fetch() { git init -q "$1" && cd "$1" && git remote add origin "$2" && git fetch -q --depth 1 origin "$3" && git checkout -q FETCH_HEAD && cd /; }; \
    fetch /src/desmume2015 https://github.com/EmulatorJS/desmume2015 "$DESMUME2015_COMMIT"; \
    fetch /src/desmume https://github.com/EmulatorJS/desmume "$DESMUME_COMMIT"; \
    fetch /src/melonds https://github.com/EmulatorJS/melonDS "$MELONDS_COMMIT"
COPY dualscreen_libretro_shim.c compat_memstream.c build-inner.sh /shim/
CMD ["bash", "/shim/build-inner.sh"]
