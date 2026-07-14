/**
 * Image scanner for Google Photos
 * Discovers and queues images from the page for processing
 * Enhanced with MutationObserver, better progress tracking, and skip-if-exists logic
 */

import { CONFIG } from './config.js';
import { Database } from './utils/database.js';
import { ImageProcessor } from './utils/imageProcessor.js';

/**
 * Scanner class for discovering and processing images
 */
export class ImageScanner {
    constructor() {
        this.seenUrls = new Set();
        this.processingQueue = [];
        this.isProcessing = false;
        this.observer = null;
        this.mutationObserver = null;
        this.scanInterval = null;
        this.onProgressCallback = null;
        this.processedCount = 0;
        this.totalDiscovered = 0;
        this.failedCount = 0;
    }

    /**
     * Initializes the scanner
     */
    start() {
        this.setupIntersectionObserver();
        this.setupMutationObserver();
        this.discoverImages();
        this.startProcessingLoop();
        this.startPeriodicScans();
        console.log('GPhotos Dedupe: Scanner started');
    }

    /**
     * Stops the scanner and cleans up resources
     */
    stop() {
        if (this.observer) {
            this.observer.disconnect();
            this.observer = null;
        }

        if (this.mutationObserver) {
            this.mutationObserver.disconnect();
            this.mutationObserver = null;
        }

        if (this.scanInterval) {
            clearInterval(this.scanInterval);
            this.scanInterval = null;
        }

        this.isProcessing = false;
        console.log('GPhotos Dedupe: Scanner stopped');
    }

    /**
     * Sets up IntersectionObserver to detect visible images
     */
    setupIntersectionObserver() {
        this.observer = new IntersectionObserver(
            (entries) => {
                entries.forEach((entry) => {
                    if (entry.isIntersecting && entry.target.tagName === 'IMG') {
                        this.enqueueImage(entry.target);
                    }
                });
            },
            CONFIG.OBSERVER_OPTIONS
        );
    }

    /**
     * Sets up MutationObserver to detect new images added to the DOM
     * This catches dynamically loaded images as users scroll
     */
    setupMutationObserver() {
        this.mutationObserver = new MutationObserver((mutations) => {
            let foundNew = false;
            mutations.forEach((mutation) => {
                mutation.addedNodes.forEach((node) => {
                    if (node.nodeType === Node.ELEMENT_NODE) {
                        if (node.tagName === 'IMG') {
                            if (this.enqueueImage(node)) foundNew = true;
                        }
                        // Also check for images within added containers
                        const images = node.querySelectorAll?.('img');
                        if (images) {
                            images.forEach((img) => {
                                if (this.enqueueImage(img)) foundNew = true;
                            });
                        }
                    }
                });
            });

            if (foundNew) {
                this.notifyProgress();
            }
        });

        this.mutationObserver.observe(document.body, {
            childList: true,
            subtree: true
        });
    }

    /**
     * Discovers all images currently on the page
     */
    discoverImages() {
        const images = document.querySelectorAll('img');
        let count = 0;
        images.forEach((img) => {
            if (this.enqueueImage(img)) count++;
            if (this.observer) {
                this.observer.observe(img);
            }
        });

        if (count > 0) {
            this.notifyProgress();
        }
    }

    /**
     * Starts periodic scans for new images
     */
    startPeriodicScans() {
        this.scanInterval = setInterval(() => {
            this.discoverImages();
        }, CONFIG.SCAN_INTERVAL);
    }

    /**
     * Adds an image to the processing queue
     * @param {HTMLImageElement} img - Image element to process
     * @returns {boolean} - True if image was enqueued
     */
    enqueueImage(img) {
        const url = img.currentSrc || img.src;

        // Validate URL
        if (!url || this.seenUrls.has(url)) {
            return false;
        }

        // Filter for Google Photos URLs
        if (!CONFIG.URL_PATTERN.test(url)) {
            return false;
        }

        this.seenUrls.add(url);
        this.totalDiscovered++;

        this.processingQueue.push({
            url,
            element: img,
            timestamp: Date.now()
        });

        // Observe for visibility
        if (this.observer) {
            this.observer.observe(img);
        }

        return true;
    }

    /**
     * Starts the processing loop
     */
    async startProcessingLoop() {
        this.isProcessing = true;

        while (this.isProcessing) {
            const job = this.processingQueue.shift();

            if (job) {
                await this.processJob(job);
                this.processedCount++;
                this.notifyProgress();
            }

            // Delay between processing items
            await new Promise((resolve) => setTimeout(resolve, CONFIG.PROCESS_DELAY));
        }
    }

    /**
     * Processes a single image job
     * @param {Object} job - Job object with url, element, and timestamp
     */
    async processJob(job) {
        try {
            // Check if already in database (skip re-processing)
            const existing = await Database.getItem(job.url);
            if (existing) {
                return; // Already processed
            }

            const { hash64, blur } = await ImageProcessor.processImage(job.element);

            const record = {
                id: job.url,
                src: job.url,
                ts: job.timestamp,
                hash64,
                blur
            };

            await Database.putItem(record);
        } catch (error) {
            // Track failed images
            this.failedCount++;
            // Silently skip CORS-tainted or failed images
            console.debug(`Failed to process image: ${job.url}`, error.message);
        }
    }

    /**
     * Sets a callback for progress updates
     * @param {Function} callback - Callback function
     */
    onProgress(callback) {
        this.onProgressCallback = callback;
    }

    /**
     * Notifies progress callback
     */
    notifyProgress() {
        if (this.onProgressCallback) {
            this.onProgressCallback({
                queueLength: this.processingQueue.length,
                processedCount: this.processedCount,
                totalDiscovered: this.totalDiscovered,
                failedCount: this.failedCount,
                // Aliases for UI compatibility
                queued: this.processingQueue.length,
                processed: this.processedCount,
                total: this.totalDiscovered
            });
        }
    }

    /**
     * Gets current processing statistics
     * @returns {Object} Statistics object
     */
    getStats() {
        return {
            queueLength: this.processingQueue.length,
            processedCount: this.processedCount,
            totalDiscovered: this.totalDiscovered,
            failedCount: this.failedCount,
            isProcessing: this.isProcessing
        };
    }
}
