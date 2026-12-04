# Device backups

Open **Games → Device data**. Prepare a backup, then download the file to a location you control. It contains your local console profile and settings, input bindings, graphics, room and hardware feedback preferences, custom shells and sticker layouts, named consoles, saved drawings, and the library files you imported with their cartridge metadata, custom artwork, and the current and previous save where available. Treat it as private. The app processes and downloads it on the device. Public guest credentials, room state, unsaved drafts, feedback, and cached assets are outside the archive.

To move to another browser or recover, open **Device data** there and choose the backup. The preview checks file integrity and shows the collections before you choose **Restore backup**. Restore applies the backup’s device settings and merges the collections. It keeps existing cards and all generations of their saves, including newer saves on the destination. It adds a numbered name when a saved console has the same name and a different appearance. Reload after it finishes to use the restored settings.

Restore validates the archive before merging data. Its durability boundary is each game and each separate local collection. If the browser closes or runs out of storage during restore, choose the same file and try again. Already restored games, saves, and drawings can stay in place. A valid staged OPFS file is reused on retry. Current settings are applied after the library and collections. If you already have drawings or saved consoles, you may need to make room for incoming entries before restoring.

The archive’s first format uses a 16-byte header containing the magic, version, and manifest length, then a bounded UTF-8 manifest and raw binary sections. ROMs, artwork, drawings, and saves carry SHA-256 checksums. The reader bounds total bytes, records, and payload sizes, verifies game headers and image formats, and calculates ROM checksums in file slices. The archive preserves files originally stored as IndexedDB Blobs or ArrayBuffers as well as files stored in the origin’s private filesystem. Export and restore work offline once this device data panel has loaded.

## Naming and existing device data

The repository rename starts a fresh browser storage namespace for settings, games, saves, drawings, and cached files. The app does not open the previous storage automatically. Before switching versions, close other tabs and export a device backup from the old version. If the picker filters out the file, rename its extension to `.dualscreen-space-backup` and restore it using Device data. An older standalone console configuration can be imported after updating its `format` field to `dualscreen-console`.

## Erase device data

In **Games → Device data**, type `DELETE` and choose **Erase device data**. Close other DualScreen Space tabs first. DualScreen Space exits the running console before clearing the local profile, settings, imported games and saves, artwork, saved consoles, drawings, and private room resume data for the current tab. A browser with Web Locks can isolate the reset from other tabs. If storage is blocked or interrupted, the reset view lists the unfinished cleanup and can retry it. Copies you downloaded remain in your files. Use **Public rooms → Delete public guest data** for your public room identity and contributions.
