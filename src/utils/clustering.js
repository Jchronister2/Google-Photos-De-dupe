/**
 * Clustering utilities for grouping duplicate photos
 * Uses Union-Find algorithm for efficient clustering
 */

import { CONFIG } from '../config.js';
import { ImageProcessor } from './imageProcessor.js';

/**
 * Clustering engine for duplicate detection
 */
export class Clustering {
    /**
     * Union-Find data structure for efficient set operations
     */
    static createUnionFind(size) {
        const parent = new Array(size);
        for (let i = 0; i < size; i++) {
            parent[i] = i;
        }

        return {
            /**
             * Finds the root of a set with path compression
             * @param {number} x - Element to find
             * @returns {number} Root of the set
             */
            find(x) {
                if (parent[x] !== x) {
                    parent[x] = this.find(parent[x]); // Path compression
                }
                return parent[x];
            },

            /**
             * Unions two sets
             * @param {number} a - First element
             * @param {number} b - Second element
             */
            union(a, b) {
                const rootA = this.find(a);
                const rootB = this.find(b);
                if (rootA !== rootB) {
                    parent[rootB] = rootA;
                }
            }
        };
    }

    /**
     * Computes duplicate groups from items array
     * @param {Array} items - Array of items with hash64 and blur properties
     * @returns {Array} Array of groups with {ids: number[], best: number}
     */
    static computeGroups(items) {
        if (items.length === 0) return [];

        // Sort by timestamp for chronological processing
        const sortedItems = [...items].sort((a, b) => a.ts - b.ts);

        // Initialize Union-Find
        const uf = this.createUnionFind(sortedItems.length);

        // Find similar items and union them
        for (let i = 0; i < sortedItems.length; i++) {
            const windowEnd = Math.min(i + CONFIG.CLUSTERING_WINDOW, sortedItems.length);

            for (let j = i + 1; j < windowEnd; j++) {
                const distance = ImageProcessor.hammingDistance(
                    sortedItems[i].hash64,
                    sortedItems[j].hash64
                );

                if (distance <= CONFIG.HAMMING_THRESHOLD) {
                    uf.union(i, j);
                }
            }
        }

        // Group items by their root
        const groupMap = new Map();
        for (let i = 0; i < sortedItems.length; i++) {
            const root = uf.find(i);
            if (!groupMap.has(root)) {
                groupMap.set(root, []);
            }
            groupMap.get(root).push(i);
        }

        // Filter out singletons and select best image per group
        const groups = [];
        for (const indices of groupMap.values()) {
            if (indices.length < 2) continue; // Skip non-duplicates

            // Find the sharpest (highest blur score) image
            let bestIndex = indices[0];
            let bestBlur = sortedItems[bestIndex].blur;

            for (const index of indices) {
                if (sortedItems[index].blur > bestBlur) {
                    bestBlur = sortedItems[index].blur;
                    bestIndex = index;
                }
            }

            groups.push({
                ids: indices,
                best: bestIndex
            });
        }

        // Sort groups by size (largest first)
        groups.sort((a, b) => b.ids.length - a.ids.length);

        return { items: sortedItems, groups };
    }

    /**
     * Exports groups to CSV format
     * @param {Array} items - Items array
     * @param {Array} groups - Groups array
     * @returns {string} CSV content
     */
    static exportToCSV(items, groups) {
        const rows = [CONFIG.CSV_HEADERS];

        groups.forEach((group, groupIndex) => {
            group.ids.forEach(itemIndex => {
                const item = items[itemIndex];
                const isBest = itemIndex === group.best ? '1' : '0';

                rows.push([
                    groupIndex,
                    isBest,
                    item.src,
                    item.hash64,
                    Math.round(item.blur)
                ]);
            });
        });

        // Convert to CSV format with proper escaping
        return rows
            .map(row =>
                row.map(value => {
                    const str = String(value);
                    // Escape quotes and wrap in quotes
                    return `"${str.replace(/"/g, '""')}"`;
                }).join(',')
            )
            .join('\r\n');
    }

    /**
     * Downloads CSV data as a file
     * @param {string} csvContent - CSV content
     * @param {string} filename - Download filename
     */
    static downloadCSV(csvContent, filename = CONFIG.EXPORT_FILENAME) {
        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);

        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        link.style.display = 'none';

        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);

        // Clean up
        setTimeout(() => URL.revokeObjectURL(url), 100);
    }
}
