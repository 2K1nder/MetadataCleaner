# MetadataCleaner

[![Tests](https://github.com/2K1nder/MetadataCleaner/actions/workflows/tests.yml/badge.svg)](https://github.com/2K1nder/MetadataCleaner/actions/workflows/tests.yml)
[![License MIT](https://img.shields.io/badge/license-MIT-3152df)](LICENSE)

Remove location data from a photo, check who authored a document or strip video timestamps. Process up to 20 files locally and download clean copies together. English and Russian interfaces are included.

**[Open the web app](https://2k1nder.github.io/MetadataCleaner/)** · [Download desktop apps](https://github.com/2K1nder/MetadataCleaner/releases/latest) · [CLI examples](#cli)
![MetadataCleaner](preview.png)

## Quick start

Download [index.html](index.html) using GitHub's **Download raw file** button. Open it in a recent desktop Edge or Chrome browser and press **EN** for English.

1. Select **Try sample files** for a locally generated JPEG, PDF and SVG, or drop your own files.
2. Expand each file to inspect its recognized fields and metadata blocks.
3. Select **Remove metadata**. The browser creates new copies and scans them again.
4. Save individual results or download a ZIP when at least two copies pass. Check failed rows separately. Files in the archive use generic numbered names.

To host with GitHub Pages, publish the directory containing index.html. The web version includes its runtime dependencies.

## What the app changes

| Input | Processing | Limits |
| --- | --- | --- |
| JPEG, PNG, WebP | Re-encode rendered pixels, then check size in pixels and selected EXIF, XMP, comment and text blocks | Still images only. PNG is default. JPEG and WebP are lossy. JPEG flattens transparency onto white. Colors, file size and bit depth can change. |
| PDF | Remove trailer Info, ID and Metadata references, discard unreachable objects, rewrite and check page count | Signed or encrypted documents may be rejected. Annotations, forms, embedded files, actions and page content may remain. |
| DOCX | Clear standard core, app and custom properties, remove common Word comment parts and references | Tracked changes, embedded media, thumbnails and revision authors may remain. |
| XLSX, PPTX, PPSX, POTX | Clear standard core, app and custom properties | Notes, comments, hidden sheets, slides and embedded files may remain. |
| SVG | Remove metadata, RDF, xmpmeta and XML comments | UTF-8 without DTD. Titles, descriptions, scripts, external references and other elements can remain. |
| MP3 | Remove leading ID3v2 and trailing ID3v1 and common APE tags, check Layer III frame boundaries | Embedded artwork in those tags is removed. Unusual frame layouts may be rejected. |

The scan is limited to supported structures. It cannot establish anonymity or remove visible personal information. This tool does not sanitize active content. Use trusted input, retain originals and review copies before sharing. Rewriting files can invalidate signatures and affect formatting. Metadata may be recreated by other software.

Up to 20 inputs and 100 MB total. MP4, MOV, PPTX, PPSX and POTX allow up to 100 MB each. Other formats allow 30 MB each. For legacy PPT, choose Save As in PowerPoint and save a PPTX copy. Raster limits are 40 MP and 16,384 pixels per side. PowerPoint packages allow 8,000 entries and 180 MB of expanded data. Other Office packages are limited to 3,500 entries and 80 MB declared uncompressed size. ZIP export is capped at 200 MB of output. Large jobs may exceed available memory.

## Desktop apps

Extract the entire ZIP before opening the app. Packages are unsigned. macOS packages are not notarized. If your platform blocks a package, use index.html in your browser.

- Windows x64 uses the installed Microsoft Edge WebView2 Runtime. Open MetadataCleaner.exe or the enclosed index.html. Windows.cs is the host source, built with .NET Framework and Microsoft.Web.WebView2 1.0.3405.78.
- Linux x64 uses Electron. Extract with a tool that preserves executable permissions and launch ./MetadataCleaner on a desktop system with Chromium dependencies and support for sandboxed user namespaces.
- macOS has separate Electron applications for Apple Silicon and Intel. Extract with Archive Utility to preserve framework links. The generic Electron icon and process name may appear.
- To run the Electron host from source, use Node.js 22+, npm ci and npm start. Runtime downloads require connectivity during installation. The page itself never needs a server.

## GPS map and selective mode

Expand GPS-demo.jpg under **Try sample files**. The demonstration uses synthetic coordinates near Almaty. Drag the map and use +, − or Center. Natural Earth boundaries from world-atlas are embedded for coarse geographic context. The map has no street data. It shows a point only when standard EXIF GPS latitude, longitude and hemisphere tags can be decoded.

**Choose what to remove** offers the groups actually recognized for that file. All start selected. To remove just EXIF location, deselect All EXIF and leave only GPS checked. Deselecting every group skips that file. A check mark after processing means the requested groups were rechecked. Unchecked information can still identify you. The original and its location remain visible in the queue until cleared.

Selective photo edits and CLI photo operations keep the source format. Removing the entire EXIF block can change display orientation. GPS removal targets the main EXIF directory. XMP, auxiliary images, video telemetry, thumbnails and other metadata may independently contain location data.

## CLI

Use Node.js 22 or newer. Photos, movies and MP3 work without npm packages. For SVG, Office and PDF run npm ci --omit=dev once inside this folder.

```sh
node cli.cjs inspect photo.heic clip.mov
node cli.cjs clean --remove gps --out private photo.jpg
node cli.cjs clean --remove tags,dates movie.mp4
node cli.cjs clean --remove "PDF Info" example.pdf
node cli.cjs clean --remove docProps/core.xml deck.pptx
node cli.cjs clean --out copies photo.heic movie.mov
```

Inspect prints JSON lines including exact group names. Treat this output as private. Clean writes uniquely numbered copies under ./clean unless --out is set. It fails individual files with no matching group in selective mode and returns a nonzero status for any errors. Supply explicit filenames or let your shell expand them. CLI input limit is 300 MB per file.

## Additional formats

| Format | What changes | Limits |
| --- | --- | --- |
| MP4, MOV | Replace recognized QuickTime user metadata boxes with equal-size empty space. Optionally reset movie, track and media creation and modification timestamps. | No re-encoding. Standard moov/mdat layouts only. Track names, timed GPS streams and private tags may remain. User metadata can include artwork and custom display information. |
| HEIC, HEIF | Clear supported EXIF and XMP item payloads in place or remove only the GPS directory. | No image conversion. Standard single-extent metadata items in mdat only. Empty metadata containers can remain. Unsupported structures are rejected. |

## Validation

Run npm test for header tests. Run node smoke.mjs and open smoke.html in Edge to check for PASS in the page title. This exercises the map controls, GPS-only selection, multiple exports, synthetic Office and MP3 fixtures, real encoded HEIC, MP4 and MOV samples, and ZIP creation.

The Windows WebView2 self-test and browser checks ran on Windows. The project owner also reported successful launches on Linux and macOS. No guarantee of universal metadata removal or desktop compatibility.


## License

[MIT](LICENSE). Bundled libraries and map data retain their own licenses. See the notices in index.html and the desktop archives.
