# Google Photos De-dupe

A local Chrome extension for finding exact and near-duplicate images while browsing Google Photos. It computes perceptual hashes in the browser, groups similar images, helps choose the sharper copy, and exports review results as CSV.

This project is unofficial and is not affiliated with or endorsed by Google.

## Features

- Scans visible Google Photos image tiles as you scroll.
- Uses 64-bit difference hashes and configurable Hamming-distance matching.
- Separates exact, identical, and visually similar matches.
- Captures available filename, dimensions, file size, date, and album metadata.
- Marks photos to keep or delete without deleting anything automatically.
- Stores scan results locally in IndexedDB.
- Exports duplicate groups to CSV for review.

## Screenshots

These captures render the shipped extension panel against synthetic photos and metadata. They show the review workflow without exposing a real photo library.

### Compare duplicate candidates

![Duplicate photo comparison and keep or delete review](docs/screenshots/duplicate-review.png)

### Review and export selections

![Marked delete candidates and CSV export controls](docs/screenshots/selection-export.png)

## Privacy and safety

- No analytics, telemetry, or project-operated server.
- Photos are fetched only from Google-hosted image URLs already available to your signed-in browser session.
- Scan data remains in the browser until you clear it.
- The extension never deletes Google Photos items. Keep/delete labels are review aids only.

Review the source and permissions before loading any unpacked browser extension.

## Install from source

1. Clone this repository.
2. Open `chrome://extensions/` in Chrome or Edge.
3. Enable **Developer mode**.
4. Select **Load unpacked** and choose this repository folder.
5. Open [Google Photos](https://photos.google.com/) and scroll through the library you want to scan.

The extension is not published in the Chrome Web Store. Google Photos can change its page structure without notice, which may require selector updates.

## Use

1. Scroll through Google Photos so image tiles become visible.
2. Open the blue `GP` button in the lower-right corner.
3. Review detected groups and use the match filters.
4. Mark likely copies as keep or delete.
5. Export CSV when you want a portable review record.

Debug helpers are available from the page console under `window.gpDebug`.

## Configuration

The main settings are in `CONFIG` near the top of `src/content-bundle.js`:

```javascript
const CONFIG = {
  HAMMING_THRESHOLD: 6,
  CLUSTERING_WINDOW: 500,
  SCAN_INTERVAL: 1500,
  MIN_IMAGE_SIZE: 48,
};
```

Lower `HAMMING_THRESHOLD` for stricter matching. Lower `CLUSTERING_WINDOW` for faster scans with fewer comparisons.

## Development

The Manifest V3 extension loads `src/content-bundle.js`. The smaller modules under `src/` are reference implementations and are not bundled automatically.

```powershell
npm test
python create_icon.py
```

`npm test` checks JavaScript syntax, validates the manifest, and rejects common local-path or credential mistakes.

## Known limitations

- Detection is limited to images loaded into the current browser page.
- Perceptual hashes can produce false positives and false negatives.
- Metadata depends on what Google Photos renders in the current UI.
- Always review results in Google Photos before deleting anything.

## License

MIT. See [LICENSE](LICENSE).
