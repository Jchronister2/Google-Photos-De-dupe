/**
 * GPhotos Dedupe (Local) - Content Script
 * Main entry point for the extension on photos.google.com
 *
 * This script orchestrates the scanning, processing, and UI components
 * to detect and display duplicate photos locally in the browser.
 */

import { ImageScanner } from './scanner.js';
import { UIController } from './ui.js';

/**
 * Main application class
 */
class GPhotosDedupeApp {
    constructor() {
        this.scanner = null;
        this.ui = null;
        this.isRunning = false;
    }

    /**
     * Initializes the application
     */
    async initialize() {
        if (this.isRunning) {
            console.warn('GPhotos Dedupe is already running');
            return;
        }

        console.log('GPhotos Dedupe: Initializing...');

        try {
            // Initialize UI
            this.ui = new UIController();
            this.ui.initialize();

            // Initialize scanner
            this.scanner = new ImageScanner();

            // Set up progress callback to update badge and progress bar
            this.scanner.onProgress((stats) => {
                this.ui.updateBadge();
                this.ui.updateProgress(stats);
            });

            // Start scanning
            this.scanner.start();

            // Initial badge update
            await this.ui.updateBadge();

            this.isRunning = true;
            console.log('GPhotos Dedupe: Ready - Scroll through your photos to detect duplicates');
        } catch (error) {
            console.error('GPhotos Dedupe: Initialization failed', error);
        }
    }

    /**
     * Stops the application and cleans up resources
     */
    shutdown() {
        if (!this.isRunning) return;

        console.log('GPhotos Dedupe: Shutting down...');

        if (this.scanner) {
            this.scanner.stop();
            this.scanner = null;
        }

        if (this.ui) {
            this.ui.destroy();
            this.ui = null;
        }

        this.isRunning = false;
        console.log('GPhotos Dedupe: Stopped');
    }
}

// Global app instance
let app = null;

/**
 * Initializes the extension when the DOM is ready
 */
function init() {
    // Ensure we're on Google Photos
    if (!window.location.hostname.includes('photos.google.com')) {
        console.log('GPhotos Dedupe: Not on photos.google.com');
        return;
    }

    // Create and initialize app
    app = new GPhotosDedupeApp();
    app.initialize();
}

// Start when DOM is ready
if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}

// Clean up on page unload
window.addEventListener('beforeunload', () => {
    if (app) {
        app.shutdown();
    }
});

// Handle visibility changes (pause/resume when tab is hidden/visible)
document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
        console.log('GPhotos Dedupe: Tab hidden, pausing...');
    } else {
        console.log('GPhotos Dedupe: Tab visible, resuming...');
        if (app && app.ui) {
            app.ui.updateBadge();
        }
    }
});
