/**
 * Image processing utilities for perceptual hashing and quality assessment
 * Handles CORS-safe canvas operations and image analysis
 */

import { CONFIG, GRAYSCALE_WEIGHTS, LAPLACIAN_KERNEL } from '../config.js';

/**
 * Creates a canvas element (OffscreenCanvas if available, otherwise regular canvas)
 * @param {number} width - Canvas width
 * @param {number} height - Canvas height
 * @returns {HTMLCanvasElement|OffscreenCanvas}
 */
function createCanvas(width, height) {
    if (typeof OffscreenCanvas !== 'undefined') {
        return new OffscreenCanvas(width, height);
    }
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    return canvas;
}

/**
 * Converts RGBA image data to grayscale
 * @param {Uint8ClampedArray} rgba - RGBA pixel data
 * @param {number} width - Image width
 * @param {number} height - Image height
 * @returns {Float32Array} Grayscale values
 */
function toGrayscale(rgba, width, height) {
    const grayscale = new Float32Array(width * height);

    for (let i = 0, j = 0; i < grayscale.length; i++, j += 4) {
        grayscale[i] =
            GRAYSCALE_WEIGHTS.R * rgba[j] +
            GRAYSCALE_WEIGHTS.G * rgba[j + 1] +
            GRAYSCALE_WEIGHTS.B * rgba[j + 2];
    }

    return grayscale;
}

/**
 * Image processor class for hashing and quality analysis
 */
export class ImageProcessor {
    /**
     * Converts an image element to ImageData with CORS handling
     * @param {HTMLImageElement} img - Image element to process
     * @returns {Promise<{data: ImageData, width: number, height: number}>}
     */
    static async imageToData(img) {
        return new Promise((resolve, reject) => {
            try {
                // Create a CORS-safe clone
                const clone = new Image();
                clone.crossOrigin = 'anonymous';
                clone.referrerPolicy = 'no-referrer';

                const src = img.currentSrc || img.src;

                clone.onload = () => {
                    try {
                        const size = CONFIG.THUMBNAIL_SIZE;
                        const naturalWidth = clone.naturalWidth || img.naturalWidth || size;
                        const naturalHeight = clone.naturalHeight || img.naturalHeight || size;

                        // Calculate scaled dimensions
                        const scale = Math.min(size / naturalWidth, size / naturalHeight);
                        const width = Math.max(1, Math.floor(naturalWidth * scale));
                        const height = Math.max(1, Math.floor(naturalHeight * scale));

                        // Draw to canvas
                        const canvas = createCanvas(width, height);
                        const ctx = canvas.getContext('2d', { willReadFrequently: true });
                        ctx.drawImage(clone, 0, 0, width, height);

                        // Extract image data
                        const imageData = ctx.getImageData(0, 0, width, height);

                        resolve({ data: imageData, width, height });
                    } catch (error) {
                        reject(new Error(`Canvas drawing error: ${error.message}`));
                    }
                };

                clone.onerror = () => reject(new Error('Image load failed'));
                clone.src = src;
            } catch (error) {
                reject(new Error(`Image processing error: ${error.message}`));
            }
        });
    }

    /**
     * Computes difference hash (dHash) from ImageData
     * @param {ImageData} imageData - Image data to hash
     * @param {number} width - Image width
     * @param {number} height - Image height
     * @returns {bigint} 64-bit hash
     */
    static computeDHash(imageData, width, height) {
        const dw = CONFIG.DHASH_WIDTH;
        const dh = CONFIG.DHASH_HEIGHT;

        // Create small canvas for dHash
        const canvas = createCanvas(dw, dh);
        const ctx = canvas.getContext('2d', { willReadFrequently: true });

        // Draw resized image to temporary canvas
        const tempCanvas = createCanvas(width, height);
        const tempCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
        const tempImageData = new ImageData(imageData.data, width, height);
        tempCtx.putImageData(tempImageData, 0, 0);

        // Downscale to dHash size
        ctx.drawImage(tempCanvas, 0, 0, dw, dh);

        // Get grayscale data
        const smallData = ctx.getImageData(0, 0, dw, dh).data;
        const grayscale = toGrayscale(smallData, dw, dh);

        // Compute difference hash
        let hash = 0n;
        for (let y = 0; y < dh; y++) {
            for (let x = 0; x < dw - 1; x++) {
                const index = y * dw + x;
                hash = (hash << 1n) | (grayscale[index] > grayscale[index + 1] ? 1n : 0n);
            }
        }

        return hash;
    }

    /**
     * Computes blur/quality score using Laplacian variance
     * @param {ImageData} imageData - Image data to analyze
     * @param {number} width - Image width
     * @param {number} height - Image height
     * @returns {number} Blur variance score (higher = sharper)
     */
    static computeBlurScore(imageData, width, height) {
        const grayscale = toGrayscale(imageData.data, width, height);

        let sum = 0;
        let sumSquared = 0;
        let count = 0;

        // Apply Laplacian kernel
        for (let y = 1; y < height - 1; y++) {
            for (let x = 1; x < width - 1; x++) {
                const index = y * width + x;

                const value =
                    LAPLACIAN_KERNEL[0] * grayscale[index - width - 1] +
                    LAPLACIAN_KERNEL[1] * grayscale[index - width] +
                    LAPLACIAN_KERNEL[2] * grayscale[index - width + 1] +
                    LAPLACIAN_KERNEL[3] * grayscale[index - 1] +
                    LAPLACIAN_KERNEL[4] * grayscale[index] +
                    LAPLACIAN_KERNEL[5] * grayscale[index + 1] +
                    LAPLACIAN_KERNEL[6] * grayscale[index + width - 1] +
                    LAPLACIAN_KERNEL[7] * grayscale[index + width] +
                    LAPLACIAN_KERNEL[8] * grayscale[index + width + 1];

                sum += value;
                sumSquared += value * value;
                count++;
            }
        }

        // Calculate variance
        const mean = sum / count;
        const variance = (sumSquared / count) - (mean * mean);

        return variance;
    }

    /**
     * Processes an image element and returns hash and quality metrics
     * @param {HTMLImageElement} img - Image element to process
     * @returns {Promise<{hash64: string, blur: number}>}
     */
    static async processImage(img) {
        const { data, width, height } = await this.imageToData(img);
        const hash = this.computeDHash(data, width, height);
        const blur = this.computeBlurScore(data, width, height);

        return {
            hash64: this.hashToHex(hash),
            blur
        };
    }

    /**
     * Converts BigInt hash to hexadecimal string
     * @param {bigint} hash - Hash value
     * @returns {string} 16-character hex string
     */
    static hashToHex(hash) {
        return hash.toString(16).padStart(16, '0');
    }

    /**
     * Computes Hamming distance between two hex hashes
     * @param {string} hashA - First hex hash
     * @param {string} hashB - Second hex hash
     * @returns {number} Hamming distance
     */
    static hammingDistance(hashA, hashB) {
        let xor = BigInt('0x' + hashA) ^ BigInt('0x' + hashB);
        let distance = 0;

        while (xor > 0n) {
            distance += Number(xor & 1n);
            xor >>= 1n;
        }

        return distance;
    }
}
