/**
 * GPhotos Dedupe - Enhanced Bundled Content Script v2.7
 *
 * v2.7 IMPROVEMENTS:
 * - Added: Album information capture when viewing photos
 * - Added: Info icon with hover tooltip showing full metadata
 * - Added: Keep/Delete filter shows flat grid (not grouped)
 * - Fixed: Metadata capture now works reliably on photo pages
 * - Updated: Show filename and file size on thumbnails (no "click to fetch" hint)
 * - Removed: Redundant View button from photo actions
 *
 * v2.6 IMPROVEMENTS:
 * - Added: Metadata extraction (file size, date, filename) when viewing photos
 * - Added: File size display on photo thumbnails for easy comparison
 * - Updated: Clear help text explaining the delete workflow
 */

// ==================== LOGGING ====================
const LOG_ENABLED = true;
const log = {
    info: (...args) => LOG_ENABLED && console.log('%c[GPD]', 'color: #2196F3; font-weight: bold;', ...args),
    success: (...args) => LOG_ENABLED && console.log('%c[GPD] ✅', 'color: #4CAF50; font-weight: bold;', ...args),
    warn: (...args) => LOG_ENABLED && console.warn('%c[GPD] ⚠️', 'color: #FF9800; font-weight: bold;', ...args),
    error: (...args) => LOG_ENABLED && console.error('%c[GPD] ❌', 'color: #f44336; font-weight: bold;', ...args),
    debug: (...args) => LOG_ENABLED && console.log('%c[GPD] 🔍', 'color: #9C27B0;', ...args),
    group: (label) => LOG_ENABLED && console.group(`%c[GPD] ${label}`, 'color: #673AB7; font-weight: bold;'),
    groupEnd: () => LOG_ENABLED && console.groupEnd(),
    table: (data) => LOG_ENABLED && console.table(data)
};

// IMMEDIATE STARTUP LOG
log.success('v2.7 loaded - scroll to scan, click photos to capture metadata');

// ==================== CONFIG ====================
const CONFIG = {
    DB_NAME: 'gpd-db',
    DB_VERSION: 5,  // Bumped for metadata fields
    STORE_NAME: 'items',

    THUMBNAIL_SIZE: 96,
    DHASH_WIDTH: 9,
    DHASH_HEIGHT: 8,

    HAMMING_THRESHOLD: 3,
    CLUSTERING_WINDOW: 500,

    SCAN_INTERVAL: 2500,  // Scan every 2.5 seconds (reduced frequency)
    PROCESS_DELAY: 100,   // Wait 100ms between processing items (smoother)

    URL_PATTERN: /\.(googleusercontent\.com|usercontent\.google\.com)/,
    VIDEO_PATTERNS: [/=dv/, /=m\d+/, /\/video/, /=s\d+.*-k/, /play_circle/, /video-thumbnail/],  // Multiple video detection patterns
    AVATAR_PATTERN: /\/ogw\//,

    DISCOVERY_SOURCES: [
        { type: 'img', selector: 'img[src*="googleusercontent.com"]' },
        { type: 'img', selector: 'img[src*="usercontent.google.com"]' },
        { type: 'background', selector: 'div[style*="background-image"]' },
        { type: 'background', selector: 'a[style*="background-image"]' },
    ],

    EXPORT_FILENAME: 'gphotos_duplicates.csv',
    CSV_HEADERS: ['group_id', 'group_type', 'is_best', 'action', 'src', 'hash64', 'blur', 'is_exact_duplicate'],

    ACTIONS: { KEEP: 'keep', DELETE: 'delete', UNDECIDED: 'undecided' },
    SORT_OPTIONS: { SIZE_DESC: 'size-desc', SIZE_ASC: 'size-asc', DATE_DESC: 'date-desc' },

    // Pagination for performance
    PAGE_SIZE: 15,  // Groups to render at once
    SCROLL_THRESHOLD: 300  // px from bottom to trigger load more
};

const GRAYSCALE_WEIGHTS = { R: 0.299, G: 0.587, B: 0.114 };
const LAPLACIAN_KERNEL = [0, -1, 0, -1, 4, -1, 0, -1, 0];

// ==================== STATS ====================
const stats = {
    scanned: 0,
    processed: 0,
    queued: 0,
    dbItems: 0,
    duplicateGroups: 0,
    videosSkipped: 0,
    exactDuplicates: 0
};

// ==================== URL UTILITIES ====================
const UrlUtils = {
    extractPhotoId(url) {
        try {
            const urlObj = new URL(url);
            const pathMatch = urlObj.pathname.match(/\/pw\/([^\/]+)/);
            return pathMatch?.[1] || urlObj.pathname;
        } catch (e) {
            return url;
        }
    },
    normalizeUrl(url) {
        try {
            const urlObj = new URL(url);
            urlObj.pathname = urlObj.pathname.replace(/=s\d+(-[a-z-]+)?/, '=s512').replace(/=w\d+-h\d+(-[a-z-]+)?/, '=s512');
            return urlObj.toString();
        } catch (e) {
            return url;
        }
    },
    // Extract base photo ID (without size params) for exact duplicate detection
    extractBaseId(url) {
        try {
            const urlObj = new URL(url);
            // Remove size params to get base identifier
            return urlObj.pathname.split('=')[0];
        } catch (e) {
            return url.split('=')[0];
        }
    },
    // Check if URL is a video
    isVideo(url, element = null) {
        // Check URL patterns
        for (const pattern of CONFIG.VIDEO_PATTERNS) {
            if (pattern.test(url)) return true;
        }
        // Check element context for video indicators
        if (element) {
            const parent = element.closest('div, a');
            if (parent) {
                // Look for video play button/overlay
                if (parent.querySelector('[aria-label*="video"], [aria-label*="Video"], .video-indicator, svg[class*="play"]')) {
                    return true;
                }
                // Check parent classes/attributes
                const classText = (parent.className || '').toLowerCase();
                if (classText.includes('video')) return true;
            }
        }
        return false;
    }
};

// ==================== METADATA SCRAPER ====================
// Scrapes photo metadata from Google Photos detail view info panel
const MetadataScraper = {
    // Called when user is viewing a photo - tries to extract metadata from info panel
    async scrapeCurrentPhoto() {
        // Wait a moment for the info panel to load
        await new Promise(r => setTimeout(r, 500));

        const metadata = {};

        // Try to find file size - looks for text like "1.6 MB" or "71.7 KB"
        const sizeMatch = document.body.innerText.match(/Backed up \(([^)]+)\)/i) ||
            document.body.innerText.match(/(\d+(?:\.\d+)?\s*(?:KB|MB|GB))/i);
        if (sizeMatch) {
            metadata.fileSize = sizeMatch[1];
            metadata.fileSizeBytes = this.parseSizeToBytes(sizeMatch[1]);
        }

        // Try to find resolution - looks for text like "3024 × 4032" or "12.2MP"
        const resMatch = document.body.innerText.match(/(\d+)\s*[×x]\s*(\d+)/);
        if (resMatch) {
            metadata.width = parseInt(resMatch[1]);
            metadata.height = parseInt(resMatch[2]);
            metadata.resolution = `${resMatch[1]}×${resMatch[2]}`;
        }

        // Try to find megapixels
        const mpMatch = document.body.innerText.match(/(\d+(?:\.\d+)?)\s*MP/i);
        if (mpMatch) {
            metadata.megapixels = parseFloat(mpMatch[1]);
        }

        // Try to find filename
        const filenameMatch = document.body.innerText.match(/(IMG_\d+|DSC_\d+|DCIM_\d+|[A-Z]{2,4}_\d+)\.(heic|jpg|jpeg|png|webp)/i);
        if (filenameMatch) {
            metadata.filename = filenameMatch[0];
        }

        // Try to find date from the URL or page
        const dateMatch = document.body.innerText.match(/([A-Z][a-z]{2}\s+\d{1,2})\n.*?(\d{1,2}:\d{2}\s*(?:AM|PM)?)/i);
        if (dateMatch) {
            metadata.dateText = dateMatch[1];
        }

        // Try to find albums - look for "In X albums" or album names in the info panel
        const albums = [];
        // Look for album section - albums are usually listed under "Albums" header
        const albumSection = document.body.innerText.match(/Albums?[\n\r]+([^\n\r]+(?:[\n\r]+[^\n\r]+)*)/i);
        if (albumSection) {
            // Extract album names (each on its own line typically)
            const albumLines = albumSection[1].split(/[\n\r]+/).slice(0, 5); // Max 5 albums
            albumLines.forEach(line => {
                const trimmed = line.trim();
                // Filter out common non-album text
                if (trimmed && trimmed.length > 1 && trimmed.length < 50 &&
                    !trimmed.match(/^(Add to album|Details|Info|Download|Delete|Edit|Share|Backed up)/i)) {
                    albums.push(trimmed);
                }
            });
        }
        if (albums.length > 0) {
            metadata.albums = albums;
        }

        return Object.keys(metadata).length > 0 ? metadata : null;
    },

    parseSizeToBytes(sizeStr) {
        const match = sizeStr.match(/(\d+(?:\.\d+)?)\s*(KB|MB|GB)/i);
        if (!match) return 0;
        const value = parseFloat(match[1]);
        const unit = match[2].toUpperCase();
        const multipliers = { 'KB': 1024, 'MB': 1024 * 1024, 'GB': 1024 * 1024 * 1024 };
        return Math.round(value * (multipliers[unit] || 1));
    },

    formatSize(bytes) {
        if (!bytes || bytes === 0) return null;
        if (bytes < 1024) return bytes + ' B';
        if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
        if (bytes < 1024 * 1024 * 1024) return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
        return (bytes / (1024 * 1024 * 1024)).toFixed(1) + ' GB';
    }
};

// ==================== IMAGE PROCESSOR ====================
const ImageProcessor = {
    async fetchImageAsBlob(imageUrl) {
        const response = await fetch(imageUrl, { credentials: 'include', mode: 'cors' });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return URL.createObjectURL(await response.blob());
    },

    async computeDHash(imageUrl) {
        let blobUrl = null;
        try {
            blobUrl = await this.fetchImageAsBlob(imageUrl);
            return await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                    try {
                        const canvas = document.createElement('canvas');
                        canvas.width = CONFIG.DHASH_WIDTH;
                        canvas.height = CONFIG.DHASH_HEIGHT;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, CONFIG.DHASH_WIDTH, CONFIG.DHASH_HEIGHT);

                        const data = ctx.getImageData(0, 0, CONFIG.DHASH_WIDTH, CONFIG.DHASH_HEIGHT).data;
                        const grayscale = [];
                        for (let i = 0; i < data.length; i += 4) {
                            grayscale.push(Math.round(GRAYSCALE_WEIGHTS.R * data[i] + GRAYSCALE_WEIGHTS.G * data[i + 1] + GRAYSCALE_WEIGHTS.B * data[i + 2]));
                        }

                        let hash = '';
                        for (let row = 0; row < CONFIG.DHASH_HEIGHT; row++) {
                            for (let col = 0; col < CONFIG.DHASH_HEIGHT; col++) {
                                hash += (grayscale[row * CONFIG.DHASH_WIDTH + col] < grayscale[row * CONFIG.DHASH_WIDTH + col + 1]) ? '1' : '0';
                            }
                        }

                        URL.revokeObjectURL(blobUrl);
                        resolve(hash);
                    } catch (e) {
                        URL.revokeObjectURL(blobUrl);
                        reject(e);
                    }
                };
                img.onerror = () => { URL.revokeObjectURL(blobUrl); reject(new Error('Load failed')); };
                img.src = blobUrl;
            });
        } catch (e) {
            if (blobUrl) URL.revokeObjectURL(blobUrl);
            throw e;
        }
    },

    async computeBlur(imageUrl) {
        let blobUrl = null;
        try {
            blobUrl = await this.fetchImageAsBlob(imageUrl);
            return await new Promise((resolve, reject) => {
                const img = new Image();
                img.onload = () => {
                    try {
                        const size = CONFIG.THUMBNAIL_SIZE;
                        const canvas = document.createElement('canvas');
                        canvas.width = size;
                        canvas.height = size;
                        const ctx = canvas.getContext('2d');
                        ctx.drawImage(img, 0, 0, size, size);

                        const data = ctx.getImageData(0, 0, size, size).data;
                        const grayscale = new Float32Array(size * size);
                        for (let i = 0; i < data.length; i += 4) {
                            grayscale[i / 4] = GRAYSCALE_WEIGHTS.R * data[i] + GRAYSCALE_WEIGHTS.G * data[i + 1] + GRAYSCALE_WEIGHTS.B * data[i + 2];
                        }

                        const laplacian = new Float32Array(size * size);
                        for (let y = 1; y < size - 1; y++) {
                            for (let x = 1; x < size - 1; x++) {
                                let sum = 0;
                                for (let ky = -1; ky <= 1; ky++) {
                                    for (let kx = -1; kx <= 1; kx++) {
                                        sum += grayscale[(y + ky) * size + (x + kx)] * LAPLACIAN_KERNEL[(ky + 1) * 3 + (kx + 1)];
                                    }
                                }
                                laplacian[y * size + x] = Math.abs(sum);
                            }
                        }

                        const variance = laplacian.reduce((s, v) => s + v * v, 0) / laplacian.length;
                        URL.revokeObjectURL(blobUrl);
                        resolve(Math.sqrt(variance));
                    } catch (e) {
                        URL.revokeObjectURL(blobUrl);
                        reject(e);
                    }
                };
                img.onerror = () => { URL.revokeObjectURL(blobUrl); reject(new Error('Load failed')); };
                img.src = blobUrl;
            });
        } catch (e) {
            if (blobUrl) URL.revokeObjectURL(blobUrl);
            throw e;
        }
    },

    hammingDistance(hash1, hash2) {
        if (!hash1 || !hash2 || hash1.length !== hash2.length) return Infinity;
        let d = 0;
        for (let i = 0; i < hash1.length; i++) if (hash1[i] !== hash2[i]) d++;
        return d;
    }
};

// ==================== DATABASE ====================
const Database = {
    db: null,
    async open() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(CONFIG.DB_NAME, CONFIG.DB_VERSION);
            req.onerror = () => reject(req.error);
            req.onsuccess = () => { this.db = req.result; resolve(this.db); };
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(CONFIG.STORE_NAME)) {
                    db.createObjectStore(CONFIG.STORE_NAME, { keyPath: 'id' });
                }
            };
        });
    },
    async ensureOpen() { if (!this.db) await this.open(); },
    async addItem(item) {
        await this.ensureOpen();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([CONFIG.STORE_NAME], 'readwrite');
            tx.objectStore(CONFIG.STORE_NAME).put(item);
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    },
    async updateItemMetadata(id, metadata) {
        await this.ensureOpen();
        const item = await this.getItem(id);
        if (!item) return null;
        const updated = { ...item, ...metadata, metadataFetched: true };
        await this.addItem(updated);
        return updated;
    },
    async getItem(id) {
        await this.ensureOpen();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([CONFIG.STORE_NAME], 'readonly');
            const req = tx.objectStore(CONFIG.STORE_NAME).get(id);
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    },
    async getAllItems() {
        await this.ensureOpen();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([CONFIG.STORE_NAME], 'readonly');
            const req = tx.objectStore(CONFIG.STORE_NAME).getAll();
            req.onsuccess = () => resolve(req.result || []);
            req.onerror = () => reject(req.error);
        });
    },
    async clearAll() {
        await this.ensureOpen();
        return new Promise((resolve, reject) => {
            const tx = this.db.transaction([CONFIG.STORE_NAME], 'readwrite');
            tx.objectStore(CONFIG.STORE_NAME).clear();
            tx.oncomplete = () => resolve();
            tx.onerror = () => reject(tx.error);
        });
    }
};

// ==================== CLUSTERING ====================
const Clustering = {
    computeGroups(items) {
        if (!items?.length) return { items: [], groups: [] };

        // First, deduplicate items by baseId (same photo appearing with different size params)
        // Keep the one with highest blur score (best quality)
        const byBaseId = new Map();
        for (let i = 0; i < items.length; i++) {
            const item = items[i];
            const key = item.baseId || item.id;
            if (!byBaseId.has(key) || item.blur > byBaseId.get(key).blur) {
                byBaseId.set(key, { ...item, originalIndex: i });
            }
        }
        const dedupedItems = Array.from(byBaseId.values());

        const n = dedupedItems.length;
        if (n === 0) return { items: dedupedItems, groups: [] };

        const parent = Array.from({ length: n }, (_, i) => i);

        const find = (x) => { if (parent[x] !== x) parent[x] = find(parent[x]); return parent[x]; };
        const union = (x, y) => { parent[find(x)] = find(y); };

        // Compare items with similar hashes
        for (let i = 0; i < n; i++) {
            for (let j = i + 1; j < n; j++) {
                if (ImageProcessor.hammingDistance(dedupedItems[i].hash64, dedupedItems[j].hash64) <= CONFIG.HAMMING_THRESHOLD) {
                    union(i, j);
                }
            }
        }

        const groupMap = new Map();
        for (let i = 0; i < n; i++) {
            const root = find(i);
            if (!groupMap.has(root)) groupMap.set(root, []);
            groupMap.get(root).push(i);
        }

        const groups = Array.from(groupMap.values())
            .filter(g => g.length >= 2)
            .map(ids => {
                // Find best (highest blur score)
                let best = ids[0];
                for (const i of ids) if (dedupedItems[i].blur > dedupedItems[best].blur) best = i;

                // Determine group type: exact duplicates vs similar photos
                const baseIds = new Set(ids.map(i => dedupedItems[i].baseId).filter(Boolean));
                const isExactDuplicate = baseIds.size === 1 && baseIds.values().next().value;

                // Check if ALL hashes are identical (hash distance 0)
                let allIdentical = true;
                const firstHash = dedupedItems[ids[0]].hash64;
                for (const i of ids) {
                    if (ImageProcessor.hammingDistance(firstHash, dedupedItems[i].hash64) > 0) {
                        allIdentical = false;
                        break;
                    }
                }

                // Group type: 'exact' (same file), 'identical' (same image), 'similar' (similar images)
                let groupType = 'similar';
                if (isExactDuplicate) {
                    groupType = 'exact';
                    stats.exactDuplicates++;
                } else if (allIdentical) {
                    groupType = 'identical';
                }

                return { ids, best, groupType, allIdentical };
            });

        groups.sort((a, b) => b.ids.length - a.ids.length);
        return { items: dedupedItems, groups };
    }
};

// ==================== IMAGE SCANNER ====================
class ImageScanner {
    constructor() {
        this.isScanning = false;
        this.processedUrls = new Set();
        this.queue = [];
        this.progressCallback = null;
        this.totalDiscovered = 0;
        this.processedCount = 0;
        this.pendingMutations = false;
        this.mutationDebounceTimer = null;
    }

    onProgress(cb) { this.progressCallback = cb; }

    start() {
        if (this.isScanning) return;
        this.isScanning = true;
        this.scanInterval = setInterval(() => this.scan(), CONFIG.SCAN_INTERVAL);
        this.setupMutationObserver();
        this.scan();
    }

    stop() {
        this.isScanning = false;
        if (this.scanInterval) clearInterval(this.scanInterval);
        if (this.mutationObserver) this.mutationObserver.disconnect();
        if (this.mutationDebounceTimer) clearTimeout(this.mutationDebounceTimer);
    }

    setupMutationObserver() {
        // Debounced observer - batch mutations to reduce jank
        this.mutationObserver = new MutationObserver(() => {
            this.pendingMutations = true;
            if (this.mutationDebounceTimer) return; // Already scheduled

            this.mutationDebounceTimer = setTimeout(() => {
                this.mutationDebounceTimer = null;
                if (this.pendingMutations) {
                    this.pendingMutations = false;
                    this.scan(); // Batch process all new images
                }
            }, 300); // Wait 300ms for mutations to settle
        });
        this.mutationObserver.observe(document.body, { childList: true, subtree: true });
    }

    scan() {
        CONFIG.DISCOVERY_SOURCES.forEach(source => {
            document.querySelectorAll(source.selector).forEach(el => {
                const result = this.extractImage(el, source.type);
                if (result) this.enqueue(result);
            });
        });
    }

    extractImage(el, type) {
        let src = type === 'img' ? (el.src || el.dataset?.src) : null;
        if (type === 'background') {
            const style = el.style.backgroundImage || getComputedStyle(el).backgroundImage;
            const match = style?.match(/url\(["']?([^"')]+)["']?\)/);
            if (match) src = match[1];
        }

        if (!src || !CONFIG.URL_PATTERN.test(src) || CONFIG.AVATAR_PATTERN.test(src)) return null;

        // Skip videos using enhanced detection
        if (UrlUtils.isVideo(src, el)) {
            stats.videosSkipped++;
            return null;
        }

        // Skip album/share tiles
        const card = el.closest('a,button,div[role="button"]');
        if (card) {
            const href = (card.getAttribute('href') || '').toLowerCase();
            if (!href.includes('/photo/') && (href.includes('/album/') || href.includes('/share/'))) return null;
        }

        const id = UrlUtils.extractPhotoId(src);
        if (this.processedUrls.has(id)) return null;

        // Extract base ID for exact duplicate detection
        const baseId = UrlUtils.extractBaseId(src);

        // Try to get the Google Photos link (not the raw image URL)
        let photoLink = null;
        const anchor = el.closest('a[href*="/photo/"]');
        if (anchor) {
            photoLink = anchor.href;
        }

        return { id, src: UrlUtils.normalizeUrl(src), element: el, baseId, photoLink };
    }

    enqueue(item) {
        if (!item || this.processedUrls.has(item.id)) return;
        this.processedUrls.add(item.id);
        this.totalDiscovered++;
        this.queue.push(item);
        stats.queued = this.queue.length;
        setTimeout(() => this.processQueue(), CONFIG.PROCESS_DELAY);
    }

    async processQueue() {
        if (!this.queue.length) return;
        const item = this.queue.shift();
        stats.queued = this.queue.length;

        try {
            if (await Database.getItem(item.id)) return;

            const [dhash, blur] = await Promise.all([
                ImageProcessor.computeDHash(item.src),
                ImageProcessor.computeBlur(item.src)
            ]);

            await Database.addItem({
                id: item.id,
                src: item.src,
                hash64: dhash,
                blur,
                baseId: item.baseId,  // Store base ID for exact duplicate detection
                photoLink: item.photoLink,  // Store Google Photos link for navigation
                timestamp: Date.now()
            });
            this.processedCount++;
            stats.processed++;
            stats.dbItems++;
            this.notifyProgress();
        } catch (e) {
            console.debug('[GPhotos Dedupe] Skip:', item.src, e.message);
        }

        if (this.queue.length) setTimeout(() => this.processQueue(), CONFIG.PROCESS_DELAY);
    }

    notifyProgress() {
        if (this.progressCallback) {
            this.progressCallback({
                processed: this.processedCount,
                queued: this.queue.length,
                total: this.totalDiscovered
            });
        }
    }
}

// ==================== ENHANCED UI CONTROLLER ====================
class UIController {
    constructor() {
        this.isPanelOpen = false;
        this.items = null;
        this.groups = null;
        this.sortedGroups = null;
        this.selections = new Map();
        this.expandedGroups = new Set();
        this.sortOrder = CONFIG.SORT_OPTIONS.SIZE_DESC;
        this.scanProgress = { processed: 0, queued: 0, total: 0 };
        // Pagination state
        this.renderedCount = 0;
        this.isLoadingMore = false;
        this.filterType = 'all';  // 'all', 'similar', 'identical', 'exact'
        this.selectionFilter = 'all';  // 'all', 'keep', 'delete'
    }

    initialize() {
        this.loadSelections();
        this.injectStyles();
        this.createFAB();
        this.createPanel();
    }

    loadSelections() {
        try {
            const data = localStorage.getItem('gpd-selections');
            if (data) this.selections = new Map(Object.entries(JSON.parse(data)));
        } catch (e) { }
    }

    saveSelections() {
        localStorage.setItem('gpd-selections', JSON.stringify(Object.fromEntries(this.selections)));
    }

    injectStyles() {
        const style = document.createElement('style');
        style.textContent = `
            #gpd-fab { position: fixed; bottom: 24px; right: 24px; z-index: 2147483647; }
            #gpd-fab button { width: 60px; height: 60px; border-radius: 50%; border: none; background: linear-gradient(135deg, #1a73e8, #1557b0); color: white; font-size: 24px; cursor: pointer; box-shadow: 0 4px 16px rgba(0,0,0,0.3); transition: all 0.2s; position: relative; display: flex; align-items: center; justify-content: center; }
            #gpd-fab button:hover { transform: scale(1.1); box-shadow: 0 6px 24px rgba(0,0,0,0.4); }
            #gpd-fab .badge { position: absolute; top: -6px; right: -6px; background: #ea4335; color: white; border-radius: 12px; padding: 2px 8px; font-size: 12px; font-weight: bold; min-width: 20px; text-align: center; }
            #gpd-fab .scanning { position: absolute; bottom: -2px; right: -2px; width: 14px; height: 14px; background: #34a853; border: 2px solid white; border-radius: 50%; animation: pulse 1.5s infinite; }
            @keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.4; } }

            #gpd-panel { position: fixed; top: 0; right: -520px; width: 520px; height: 100vh; background: white; box-shadow: -4px 0 24px rgba(0,0,0,0.2); z-index: 2147483647; transition: right 0.3s; display: flex; flex-direction: column; font-family: system-ui, -apple-system, sans-serif; }
            #gpd-panel.open { right: 0; }

            .gpd-header { padding: 20px; background: linear-gradient(135deg, #1a73e8, #1557b0); color: white; }
            .gpd-header h2 { margin: 0 0 16px 0; font-size: 20px; display: flex; justify-content: space-between; align-items: center; }
            .gpd-header .close { background: rgba(255,255,255,0.2); border: none; color: white; width: 32px; height: 32px; border-radius: 50%; cursor: pointer; font-size: 18px; }
            .gpd-header .close:hover { background: rgba(255,255,255,0.3); }

            .gpd-stats { display: grid; grid-template-columns: repeat(3, 1fr); gap: 12px; }
            .gpd-stat { background: rgba(255,255,255,0.15); padding: 12px; border-radius: 8px; text-align: center; }
            .gpd-stat-value { font-size: 28px; font-weight: 700; }
            .gpd-stat-label { font-size: 11px; opacity: 0.9; text-transform: uppercase; }

            .gpd-summary { padding: 12px 20px; background: #e8f0fe; border-bottom: 1px solid #d2e3fc; font-size: 13px; color: #1967d2; display: none; justify-content: space-between; align-items: center; }
            .gpd-summary.active { display: flex; }

            .gpd-toolbar { display: flex; gap: 8px; padding: 12px 20px; background: #f8f9fa; border-bottom: 1px solid #e8eaed; flex-wrap: wrap; align-items: center; }
            .gpd-toolbar select { padding: 8px 12px; border: 1px solid #dadce0; border-radius: 6px; font-size: 13px; background: white; color: #202124; cursor: pointer; }
            .gpd-toolbar select:focus { outline: 2px solid #1a73e8; outline-offset: -1px; }
            .gpd-btn { padding: 8px 14px; border: 1px solid #dadce0; background: white; color: #202124; border-radius: 6px; cursor: pointer; font-size: 13px; transition: all 0.2s; }
            .gpd-btn:hover { background: #f1f3f4; border-color: #1a73e8; }
            .gpd-btn.primary { background: #1a73e8; color: white; border-color: #1a73e8; }
            .gpd-btn.primary:hover { background: #1557b0; }
            .gpd-btn.danger { background: #ea4335; color: white; border-color: #ea4335; }
            .gpd-btn[title]:hover { position: relative; }

            .gpd-list { flex: 1; overflow-y: auto; padding: 16px; }

            .gpd-empty { text-align: center; padding: 60px 24px; color: #5f6368; }
            .gpd-empty-icon { font-size: 64px; margin-bottom: 16px; }
            .gpd-empty h3 { margin: 0 0 8px; color: #202124; }

            .gpd-group { background: white; border: 1px solid #e8eaed; border-radius: 12px; margin-bottom: 12px; overflow: hidden; transition: box-shadow 0.2s; }
            .gpd-group:hover { box-shadow: 0 2px 12px rgba(0,0,0,0.1); }
            .gpd-group.type-exact { border-left: 4px solid #9e9e9e; }
            .gpd-group.type-identical { border-left: 4px solid #ff9800; }
            .gpd-group.type-similar { border-left: 4px solid #ea4335; }
            .gpd-group-header { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; background: #f8f9fa; cursor: pointer; color: #202124; }
            .gpd-group-header:hover { background: #f1f3f4; }
            .gpd-group-title { font-weight: 600; display: flex; align-items: center; gap: 8px; color: #202124; }
            .gpd-group-title .icon { transition: transform 0.2s; color: #5f6368; }
            .gpd-group.expanded .gpd-group-title .icon { transform: rotate(180deg); }
            .gpd-group-count { background: #e8eaed; padding: 2px 8px; border-radius: 12px; font-size: 12px; color: #5f6368; }
            .gpd-group-type { padding: 2px 8px; border-radius: 12px; font-size: 11px; font-weight: 500; }
            .gpd-group-type.exact { background: #e0e0e0; color: #616161; }
            .gpd-group-type.identical { background: #fff3e0; color: #e65100; }
            .gpd-group-type.similar { background: #ffebee; color: #c62828; }
            .gpd-group-actions button { padding: 6px 12px; border: none; border-radius: 6px; font-size: 12px; cursor: pointer; background: #e6f4ea; color: #137333; }
            .gpd-group-actions button:hover { background: #ceead6; }
            .gpd-group-body { display: none; padding: 16px; }
            .gpd-group.expanded .gpd-group-body { display: block; }
            .gpd-group-note { font-size: 12px; color: #666; margin-bottom: 12px; padding: 8px; background: #f5f5f5; border-radius: 6px; }

            .gpd-load-more { text-align: center; padding: 16px; }
            .gpd-load-more button { padding: 12px 24px; }

            .gpd-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 12px; }

            .gpd-item { position: relative; border-radius: 8px; overflow: hidden; border: 3px solid transparent; transition: all 0.2s; background: #f8f9fa; }
            .gpd-item.keep { border-color: #34a853; }
            .gpd-item.delete { border-color: #ea4335; }
            .gpd-item img { width: 100%; aspect-ratio: 1; object-fit: cover; display: block; cursor: pointer; }
            .gpd-item:hover img { opacity: 0.9; }

            .gpd-badge { position: absolute; top: 6px; left: 6px; padding: 3px 8px; border-radius: 4px; font-size: 10px; font-weight: 600; text-transform: uppercase; }
            .gpd-badge.first { background: #1a73e8; color: white; }
            .gpd-badge.keep { background: #34a853; color: white; }
            .gpd-badge.delete { background: #ea4335; color: white; }

            .gpd-meta { position: absolute; top: 6px; right: 6px; background: rgba(0,0,0,0.75); color: white; padding: 3px 6px; border-radius: 4px; font-size: 10px; font-weight: 500; max-width: 90%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }

            .gpd-info-icon { position: absolute; bottom: 6px; right: 6px; width: 22px; height: 22px; background: rgba(26,115,232,0.9); color: white; border-radius: 50%; font-size: 13px; display: flex; align-items: center; justify-content: center; cursor: pointer; z-index: 5; box-shadow: 0 2px 4px rgba(0,0,0,0.3); font-weight: bold; }
            .gpd-info-icon:hover { background: rgba(21,87,176,1); transform: scale(1.1); }

            .gpd-tooltip { position: absolute; bottom: 32px; right: 6px; background: rgba(0,0,0,0.95); color: white; padding: 10px 12px; border-radius: 6px; font-size: 11px; line-height: 1.5; z-index: 100; min-width: 160px; max-width: 220px; display: none; box-shadow: 0 4px 12px rgba(0,0,0,0.4); pointer-events: none; }
            .gpd-info-icon:hover + .gpd-tooltip { display: block; }
            .gpd-tooltip-row { display: flex; justify-content: space-between; gap: 8px; margin-bottom: 4px; }
            .gpd-tooltip-row:last-child { margin-bottom: 0; }
            .gpd-tooltip-label { color: #aaa; }
            .gpd-tooltip-value { font-weight: 500; text-align: right; }
            .gpd-tooltip-albums { margin-top: 6px; padding-top: 6px; border-top: 1px solid rgba(255,255,255,0.2); }
            .gpd-tooltip-albums .gpd-tooltip-label { display: block; margin-bottom: 4px; }
            .gpd-tooltip-album { background: rgba(255,255,255,0.15); padding: 2px 6px; border-radius: 3px; font-size: 10px; margin: 2px 0; display: inline-block; }

            .gpd-flat-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 12px; padding: 16px; }
            .gpd-flat-header { padding: 16px 16px 0; color: #202124; font-size: 14px; font-weight: 500; }

            .gpd-item-actions { position: absolute; bottom: 6px; left: 6px; right: 6px; display: flex; gap: 4px; opacity: 0; transition: opacity 0.2s; }
            .gpd-item:hover .gpd-item-actions { opacity: 1; }
            .gpd-item-actions button { flex: 1; padding: 6px; border: none; border-radius: 4px; font-size: 10px; font-weight: 500; cursor: pointer; }
            .gpd-item-actions .keep { background: rgba(52,168,83,0.9); color: white; }
            .gpd-item-actions .del { background: rgba(234,67,53,0.9); color: white; }

            .gpd-actions { display: flex; gap: 8px; padding: 16px 20px; background: #f8f9fa; border-top: 1px solid #e8eaed; }
            .gpd-actions button { flex: 1; }
            .gpd-actions .gpd-btn { color: #202124; }
            .gpd-actions .gpd-btn.danger { color: white; }

            .gpd-modal { position: fixed; top: 0; left: 0; right: 0; bottom: 0; background: rgba(0,0,0,0.5); z-index: 2147483648; display: flex; align-items: center; justify-content: center; }
            .gpd-modal-content { background: #ffffff; border-radius: 12px; max-width: 500px; max-height: 80vh; overflow: auto; padding: 24px; color: #202124; }
            .gpd-modal h3 { margin: 0 0 16px; color: #202124; font-size: 20px; }
            .gpd-modal h4 { margin: 20px 0 12px; color: #202124; font-size: 16px; }
            .gpd-modal p { color: #3c4043; margin: 8px 0; }
            .gpd-modal ol { padding-left: 20px; color: #3c4043; }
            .gpd-modal ul { padding-left: 20px; color: #3c4043; }
            .gpd-modal li { margin-bottom: 12px; line-height: 1.5; color: #3c4043; }
            .gpd-modal strong { color: #202124; }
        `;
        document.head.appendChild(style);
    }

    createFAB() {
        const fab = document.createElement('div');
        fab.id = 'gpd-fab';
        fab.innerHTML = `
            <button title="Find Duplicate Photos">
                🔍
                <span class="badge" style="display:none">0</span>
                <span class="scanning" style="display:none"></span>
            </button>
        `;
        fab.querySelector('button').addEventListener('click', () => this.togglePanel());
        document.body.appendChild(fab);
    }

    createPanel() {
        const panel = document.createElement('div');
        panel.id = 'gpd-panel';
        panel.innerHTML = `
            <div class="gpd-header">
                <h2>
                    <span>🔍 Duplicate Photos</span>
                    <button class="close">✕</button>
                </h2>
                <div class="gpd-stats">
                    <div class="gpd-stat"><div class="gpd-stat-value" id="stat-groups">0</div><div class="gpd-stat-label">Groups</div></div>
                    <div class="gpd-stat"><div class="gpd-stat-value" id="stat-photos">0</div><div class="gpd-stat-label">Duplicates</div></div>
                    <div class="gpd-stat"><div class="gpd-stat-value" id="stat-deletable">0</div><div class="gpd-stat-label">Can Remove</div></div>
                </div>
            </div>
            <div class="gpd-summary">
                <span id="summary-text"></span>
                <button class="gpd-btn" id="clear-selections" title="Clear all selected photos">Clear</button>
            </div>
            <div class="gpd-toolbar">
                <select id="sort-select" title="Sort duplicate groups">
                    <option value="size-desc">Most Duplicates</option>
                    <option value="size-asc">Fewest Duplicates</option>
                    <option value="date-desc">Newest</option>
                </select>
                <select id="filter-select" title="Filter by duplicate type">
                    <option value="all">All Types</option>
                    <option value="similar">⚠️ Similar (Review)</option>
                    <option value="identical">🔶 Identical</option>
                    <option value="exact">✓ Same File</option>
                </select>
                <select id="selection-filter" title="Filter by selection status">
                    <option value="all">All Photos</option>
                    <option value="keep">✓ Marked Keep</option>
                    <option value="delete">🗑️ Marked Delete</option>
                </select>
                <button class="gpd-btn primary" id="auto-select" title="Auto-select duplicates in all visible groups (keeps newest)">⚡ Auto-Select</button>
                <button class="gpd-btn" id="refresh-btn" title="Rescan page for new photos">🔄</button>
                <button class="gpd-btn" id="help-btn" title="How to use this extension">❓</button>
            </div>
            <div class="gpd-list"></div>
            <div class="gpd-actions">
                <button class="gpd-btn" id="export-btn" title="Export duplicate data to CSV file">📊 Export CSV</button>
                <button class="gpd-btn danger" id="clear-btn" title="Clear all scanned data and selections">🗑️ Reset</button>
            </div>
        `;

        panel.querySelector('.close').addEventListener('click', () => this.closePanel());
        panel.querySelector('#sort-select').addEventListener('change', (e) => { this.sortOrder = e.target.value; this.renderGroups(); });
        panel.querySelector('#filter-select').addEventListener('change', (e) => { this.filterType = e.target.value; this.renderGroups(); });
        panel.querySelector('#selection-filter').addEventListener('change', (e) => { this.selectionFilter = e.target.value; this.renderGroups(); });
        panel.querySelector('#auto-select').addEventListener('click', () => this.autoSelectAll());
        panel.querySelector('#refresh-btn').addEventListener('click', () => this.openPanel());
        panel.querySelector('#clear-selections').addEventListener('click', () => this.clearSelections());
        panel.querySelector('#export-btn').addEventListener('click', () => this.exportCSV());
        panel.querySelector('#clear-btn').addEventListener('click', () => this.clearDatabase());
        panel.querySelector('#help-btn').addEventListener('click', () => this.showHelp());

        document.body.appendChild(panel);

        // Add scroll listener for pagination
        const list = panel.querySelector('.gpd-list');
        list.addEventListener('scroll', () => this.handleScroll(list));
    }

    async togglePanel() {
        if (this.isPanelOpen) this.closePanel();
        else await this.openPanel();
    }

    async openPanel() {
        // Show panel immediately with loading state
        document.getElementById('gpd-panel').classList.add('open');
        this.isPanelOpen = true;

        const list = document.querySelector('.gpd-list');
        list.innerHTML = '<div class="gpd-empty"><div class="gpd-empty-icon">⏳</div><h3>Loading...</h3><p>Analyzing photos for duplicates...</p></div>';

        // Use requestAnimationFrame to allow UI to update before heavy computation
        await new Promise(r => requestAnimationFrame(r));

        const items = await Database.getAllItems();
        const startTime = performance.now();
        const result = Clustering.computeGroups(items);
        const elapsed = (performance.now() - startTime).toFixed(0);

        log.info(`Loaded ${items.length} photos → ${result.groups.length} duplicate groups (${elapsed}ms)`);

        this.items = result.items;
        this.groups = result.groups;
        this.renderedCount = 0;  // Reset pagination

        this.updateStats();
        this.renderGroups();
    }

    async refreshPanel() {
        // Refresh panel data without closing/reopening
        if (!this.isPanelOpen) return;

        const items = await Database.getAllItems();
        const result = Clustering.computeGroups(items);

        // Only re-render if group count changed
        if (result.groups.length !== this.groups?.length) {
            log.info(`Duplicates updated: ${this.groups?.length || 0} → ${result.groups.length} groups`);
            this.items = result.items;
            this.groups = result.groups;
            this.renderedCount = 0;
            this.updateStats();
            this.renderGroups();
        }
    }

    closePanel() {
        document.getElementById('gpd-panel').classList.remove('open');
        this.isPanelOpen = false;
    }

    updateStats() {
        const groups = this.groups?.length || 0;
        let photos = 0, deletable = 0;
        // Count by type
        let exactCount = 0, identicalCount = 0, similarCount = 0;
        this.groups?.forEach(g => {
            photos += g.ids.length;
            deletable += g.ids.length - 1;
            if (g.groupType === 'exact') exactCount++;
            else if (g.groupType === 'identical') identicalCount++;
            else similarCount++;
        });

        document.getElementById('stat-groups').textContent = groups;
        document.getElementById('stat-photos').textContent = photos;
        document.getElementById('stat-deletable').textContent = deletable;

        stats.duplicateGroups = groups;
    }

    getFilteredGroups() {
        if (!this.groups) return [];
        let filtered = this.groups;

        // Filter by group type only (selection filter is handled by renderFlatGrid)
        if (this.filterType !== 'all') {
            filtered = filtered.filter(g => g.groupType === this.filterType);
        }

        return filtered;
    }

    renderGroups() {
        const list = document.querySelector('.gpd-list');
        list.innerHTML = '';
        this.renderedCount = 0;

        // For Keep/Delete filter, show flat grid instead of groups
        if (this.selectionFilter === 'keep' || this.selectionFilter === 'delete') {
            this.renderFlatGrid(list);
            return;
        }

        const filtered = this.getFilteredGroups();

        if (!filtered?.length) {
            let msg, title;
            if (this.filterType !== 'all') {
                title = 'No duplicates found';
                msg = `No ${this.filterType} duplicates found. Try changing the filter.`;
            } else {
                title = 'No duplicates found';
                msg = 'Keep scrolling through your photos to detect duplicates.';
            }
            list.innerHTML = `<div class="gpd-empty"><div class="gpd-empty-icon">📷</div><h3>${title}</h3><p>${msg}</p></div>`;
            return;
        }

        this.sortedGroups = this.getSortedGroups(filtered);
        this.renderMoreGroups();
        this.updateSelectionSummary();
    }

    renderFlatGrid(list) {
        // Collect all items matching the selection filter
        const matchingItems = [];
        if (this.items) {
            for (const item of this.items) {
                if (this.selections.get(item.id) === this.selectionFilter) {
                    matchingItems.push(item);
                }
            }
        }

        if (!matchingItems.length) {
            const title = this.selectionFilter === 'keep' ? 'No photos marked to keep' : 'No photos marked for deletion';
            const msg = this.selectionFilter === 'keep'
                ? 'Use the "Keep" button on photos you want to keep.'
                : 'Use the "Delete" button on photos you want to remove.';
            list.innerHTML = `<div class="gpd-empty"><div class="gpd-empty-icon">📷</div><h3>${title}</h3><p>${msg}</p></div>`;
            return;
        }

        const headerText = this.selectionFilter === 'keep'
            ? `✓ ${matchingItems.length} photos marked to keep`
            : `🗑️ ${matchingItems.length} photos marked for deletion`;
        list.innerHTML = `<div class="gpd-flat-header">${headerText}</div><div class="gpd-flat-grid"></div>`;

        const grid = list.querySelector('.gpd-flat-grid');
        matchingItems.forEach(item => {
            grid.appendChild(this.createFlatItem(item));
        });

        this.updateSelectionSummary();
    }

    createFlatItem(item) {
        const selection = this.selections.get(item.id);

        // Format metadata for display
        const sizeDisplay = item.fileSize || (item.fileSizeBytes ? MetadataScraper.formatSize(item.fileSizeBytes) : null);
        const resDisplay = item.resolution || (item.megapixels ? `${item.megapixels}MP` : null);
        const hasMetadata = sizeDisplay || resDisplay || item.filename || item.albums;

        // Build compact display text
        let metaBadgeText = '';
        if (item.filename) {
            metaBadgeText = item.filename;
            if (sizeDisplay) metaBadgeText += ` (${sizeDisplay})`;
        } else if (sizeDisplay) {
            metaBadgeText = sizeDisplay;
        }

        // Build tooltip content
        let tooltipHtml = '';
        if (item.filename) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">File:</span><span class="gpd-tooltip-value">${item.filename}</span></div>`;
        if (sizeDisplay) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">Size:</span><span class="gpd-tooltip-value">${sizeDisplay}</span></div>`;
        if (resDisplay) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">Resolution:</span><span class="gpd-tooltip-value">${resDisplay}</span></div>`;
        if (item.albums && item.albums.length > 0) {
            tooltipHtml += `<div class="gpd-tooltip-albums"><span class="gpd-tooltip-label">Albums:</span>`;
            item.albums.forEach(a => { tooltipHtml += `<div class="gpd-tooltip-album">${a}</div>`; });
            tooltipHtml += `</div>`;
        }

        const itemDiv = document.createElement('div');
        itemDiv.className = 'gpd-item' + (selection === 'keep' ? ' keep' : '') + (selection === 'delete' ? ' delete' : '');

        itemDiv.innerHTML = `
            <img src="${item.src}" loading="lazy">
            ${selection === 'keep' ? '<span class="gpd-badge keep">KEEP</span>' : ''}
            ${selection === 'delete' ? '<span class="gpd-badge delete">DELETE</span>' : ''}
            ${metaBadgeText ? `<div class="gpd-meta">${metaBadgeText}</div>` : ''}
            ${hasMetadata ? `<div class="gpd-info-icon">i</div><div class="gpd-tooltip">${tooltipHtml}</div>` : ''}
            <div class="gpd-item-actions">
                <button class="keep">Keep</button>
                <button class="del">Delete</button>
            </div>
        `;

        itemDiv.querySelector('img').addEventListener('click', () => this.viewPhoto(item));
        itemDiv.querySelector('.keep').addEventListener('click', (e) => { e.stopPropagation(); this.toggleFlatSelection(item.id, 'keep', itemDiv); });
        itemDiv.querySelector('.del').addEventListener('click', (e) => { e.stopPropagation(); this.toggleFlatSelection(item.id, 'delete', itemDiv); });

        return itemDiv;
    }

    toggleFlatSelection(id, action, div) {
        if (this.selections.get(id) === action) {
            this.selections.delete(id);
        } else {
            this.selections.set(id, action);
        }
        this.saveSelections();
        // Re-render the flat grid to update the view
        this.renderGroups();
    }

    renderMoreGroups() {
        const list = document.querySelector('.gpd-list');
        const startIdx = this.renderedCount;
        const endIdx = Math.min(startIdx + CONFIG.PAGE_SIZE, this.sortedGroups.length);

        // Remove existing load more button
        const existingBtn = list.querySelector('.gpd-load-more');
        if (existingBtn) existingBtn.remove();

        for (let i = startIdx; i < endIdx; i++) {
            list.appendChild(this.createGroup(this.sortedGroups[i], i));
        }

        this.renderedCount = endIdx;

        // Add load more indicator if there are more groups
        if (this.renderedCount < this.sortedGroups.length) {
            const remaining = this.sortedGroups.length - this.renderedCount;
            const loadMore = document.createElement('div');
            loadMore.className = 'gpd-load-more';
            loadMore.innerHTML = `<button class="gpd-btn">${remaining} more groups - scroll or click to load</button>`;
            loadMore.querySelector('button').addEventListener('click', () => this.renderMoreGroups());
            list.appendChild(loadMore);
        }

        this.isLoadingMore = false;
    }

    handleScroll(list) {
        if (this.isLoadingMore) return;
        if (!this.sortedGroups || this.renderedCount >= this.sortedGroups.length) return;

        const scrollBottom = list.scrollHeight - list.scrollTop - list.clientHeight;
        if (scrollBottom < CONFIG.SCROLL_THRESHOLD) {
            this.isLoadingMore = true;
            this.renderMoreGroups();
        }
    }

    getSortedGroups(groups) {
        const g = [...(groups || this.groups)];
        switch (this.sortOrder) {
            case 'size-asc': g.sort((a, b) => a.ids.length - b.ids.length); break;
            case 'date-desc': g.sort((a, b) => this.items[b.ids[0]].timestamp - this.items[a.ids[0]].timestamp); break;
            default: g.sort((a, b) => b.ids.length - a.ids.length);
        }
        return g;
    }

    createGroup(group, index) {
        const div = document.createElement('div');
        div.className = 'gpd-group type-' + (group.groupType || 'similar') + (this.expandedGroups.has(index) ? ' expanded' : '');

        // Group type badge and description
        const typeLabels = {
            'exact': { label: '✓ Same File', class: 'exact', note: 'These appear to be the same photo file shown in multiple places. Usually safe to ignore.' },
            'identical': { label: '🔶 Identical', class: 'identical', note: 'Different photos that look exactly the same. Click to open and compare quality.' },
            'similar': { label: '⚠️ Similar', class: 'similar', note: 'Photos that look similar but may be different. Review carefully before deleting.' }
        };
        const typeInfo = typeLabels[group.groupType] || typeLabels.similar;

        div.innerHTML = `
            <div class="gpd-group-header">
                <div class="gpd-group-title">
                    <span class="icon">▼</span>
                    Group ${index + 1}
                    <span class="gpd-group-count">${group.ids.length} photos</span>
                    <span class="gpd-group-type ${typeInfo.class}">${typeInfo.label}</span>
                </div>
                <div class="gpd-group-actions"><button title="Keep first photo, mark others for deletion">✓ Keep First</button></div>
            </div>
            <div class="gpd-group-body">
                <div class="gpd-group-note">${typeInfo.note}</div>
                <div class="gpd-grid"></div>
            </div>
        `;

        div.querySelector('.gpd-group-header').addEventListener('click', (e) => {
            if (e.target.tagName === 'BUTTON') return;
            this.expandedGroups.has(index) ? this.expandedGroups.delete(index) : this.expandedGroups.add(index);
            div.classList.toggle('expanded');
        });

        div.querySelector('.gpd-group-actions button').addEventListener('click', (e) => {
            e.stopPropagation();
            this.keepBestInGroup(group);
        });

        const grid = div.querySelector('.gpd-grid');
        group.ids.forEach((idx, photoIndex) => {
            const item = this.items[idx];
            const selection = this.selections.get(item.id);

            // Format metadata for display
            const sizeDisplay = item.fileSize || (item.fileSizeBytes ? MetadataScraper.formatSize(item.fileSizeBytes) : null);
            const resDisplay = item.resolution || (item.megapixels ? `${item.megapixels}MP` : null);
            const hasMetadata = sizeDisplay || resDisplay || item.filename || item.albums;

            // Build compact display text for the top-right badge
            let metaBadgeText = '';
            if (item.filename) {
                metaBadgeText = item.filename;
                if (sizeDisplay) metaBadgeText += ` (${sizeDisplay})`;
            } else if (sizeDisplay) {
                metaBadgeText = sizeDisplay;
            }

            // Build tooltip content
            let tooltipHtml = '';
            if (item.filename) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">File:</span><span class="gpd-tooltip-value">${item.filename}</span></div>`;
            if (sizeDisplay) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">Size:</span><span class="gpd-tooltip-value">${sizeDisplay}</span></div>`;
            if (resDisplay) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">Resolution:</span><span class="gpd-tooltip-value">${resDisplay}</span></div>`;
            if (item.dateText) tooltipHtml += `<div class="gpd-tooltip-row"><span class="gpd-tooltip-label">Date:</span><span class="gpd-tooltip-value">${item.dateText}</span></div>`;
            if (item.albums && item.albums.length > 0) {
                tooltipHtml += `<div class="gpd-tooltip-albums"><span class="gpd-tooltip-label">Albums:</span>`;
                item.albums.forEach(a => { tooltipHtml += `<div class="gpd-tooltip-album">${a}</div>`; });
                tooltipHtml += `</div>`;
            }

            const itemDiv = document.createElement('div');
            itemDiv.className = 'gpd-item' + (selection === 'keep' ? ' keep' : '') + (selection === 'delete' ? ' delete' : '');

            itemDiv.innerHTML = `
                <img src="${item.src}" loading="lazy">
                ${photoIndex === 0 ? '<span class="gpd-badge first">#1</span>' : ''}
                ${selection === 'keep' ? '<span class="gpd-badge keep">KEEP</span>' : ''}
                ${selection === 'delete' ? '<span class="gpd-badge delete">DELETE</span>' : ''}
                ${metaBadgeText ? `<div class="gpd-meta">${metaBadgeText}</div>` : ''}
                ${hasMetadata ? `<div class="gpd-info-icon">i</div><div class="gpd-tooltip">${tooltipHtml}</div>` : ''}
                <div class="gpd-item-actions">
                    <button class="keep">Keep</button>
                    <button class="del">Delete</button>
                </div>
            `;

            itemDiv.querySelector('img').addEventListener('click', () => this.viewPhoto(item));
            itemDiv.querySelector('.keep').addEventListener('click', (e) => { e.stopPropagation(); this.toggleSelection(item.id, 'keep', itemDiv); });
            itemDiv.querySelector('.del').addEventListener('click', (e) => { e.stopPropagation(); this.toggleSelection(item.id, 'delete', itemDiv); });

            grid.appendChild(itemDiv);
        });

        return div;
    }

    toggleSelection(id, action, div) {
        if (this.selections.get(id) === action) {
            this.selections.delete(id);
            div.classList.remove('keep', 'delete');
            div.querySelectorAll('.gpd-badge.keep, .gpd-badge.delete').forEach(b => b.remove());
        } else {
            this.selections.set(id, action);
            div.classList.remove('keep', 'delete');
            div.classList.add(action);
            div.querySelectorAll('.gpd-badge.keep, .gpd-badge.delete').forEach(b => b.remove());
            const badge = document.createElement('span');
            badge.className = `gpd-badge ${action}`;
            badge.textContent = action.toUpperCase();
            div.appendChild(badge);
        }
        this.saveSelections();
        this.updateSelectionSummary();
    }

    keepBestInGroup(group) {
        // Keep the first photo, mark others for deletion
        group.ids.forEach((idx, i) => {
            const item = this.items[idx];
            this.selections.set(item.id, i === 0 ? 'keep' : 'delete');
        });
        this.saveSelections();
        this.renderGroups();
    }

    autoSelectAll() {
        // Only apply to currently filtered/visible groups
        // Keep first photo in each group, mark others for deletion
        const filteredGroups = this.getFilteredGroups();
        filteredGroups.forEach(g => {
            g.ids.forEach((idx, i) => {
                this.selections.set(this.items[idx].id, i === 0 ? 'keep' : 'delete');
            });
        });
        this.saveSelections();
        this.renderGroups();
    }

    clearSelections() {
        this.selections.clear();
        this.saveSelections();
        this.renderGroups();
    }

    updateSelectionSummary() {
        let keep = 0, del = 0;
        this.selections.forEach(v => v === 'keep' ? keep++ : del++);

        const summary = document.querySelector('.gpd-summary');
        const text = document.getElementById('summary-text');

        if (keep || del) {
            summary.classList.add('active');
            text.textContent = `${keep} to keep, ${del} to delete`;
        } else {
            summary.classList.remove('active');
        }
    }

    viewPhoto(item) {
        // Priority 1: Use stored Google Photos link if available
        if (item.photoLink) {
            log.info('Opening photo:', item.photoLink.substring(0, 60) + '...');
            window.open(item.photoLink, '_blank');
            return;
        }

        // Priority 2: Find the photo on the current page by its ID or baseId
        const itemId = item.id;
        const itemBaseId = item.baseId || UrlUtils.extractBaseId(item.src);

        for (const source of CONFIG.DISCOVERY_SOURCES) {
            const elements = document.querySelectorAll(source.selector);

            for (const el of elements) {
                let src = source.type === 'img' ? el.src : null;
                if (source.type === 'background') {
                    const match = el.style.backgroundImage?.match(/url\(["']?([^"')]+)["']?\)/);
                    if (match) src = match[1];
                }
                if (!src) continue;

                const elId = UrlUtils.extractPhotoId(src);
                const elBaseId = UrlUtils.extractBaseId(src);

                // Match by exact ID or baseId
                if (elId !== itemId && elBaseId !== itemBaseId) continue;

                // Found matching element - try to get anchor
                const anchor = el.closest('a[href*="/photo/"]');
                if (anchor) {
                    log.info('Opening photo from page:', anchor.href.substring(0, 60) + '...');
                    window.open(anchor.href, '_blank');
                    return;
                }

                // No anchor - try clicking the element to open it
                const clickTarget = el.closest('a, div[role="button"], [data-id]') || el;
                if (clickTarget && clickTarget !== el) {
                    log.info('Clicking photo element to open');
                    clickTarget.click();
                    return;
                }
            }
        }

        // Priority 3: No link found - open raw image URL as fallback
        log.warn('No Google Photos link found, opening raw image');
        window.open(item.src, '_blank');
    }

    async updateBadge() {
        const badge = document.querySelector('#gpd-fab .badge');
        const items = await Database.getAllItems();
        const result = Clustering.computeGroups(items);
        const count = result.groups.length;

        if (count > 0) {
            badge.style.display = 'block';
            badge.textContent = count > 999 ? '999+' : count;
        } else {
            badge.style.display = 'none';
        }
    }

    updateProgress(prog) {
        this.scanProgress = prog;
        // Just update the FAB scanning indicator
        const scanning = document.querySelector('#gpd-fab .scanning');
        if (scanning) {
            scanning.style.display = prog.queued > 0 ? 'block' : 'none';
        }
    }

    exportCSV() {
        const rows = [CONFIG.CSV_HEADERS.join(',')];
        this.groups.forEach((g, gi) => {
            g.ids.forEach(idx => {
                const item = this.items[idx];
                const isExact = g.groupType === 'exact' ? 1 : 0;
                rows.push([gi, g.groupType || 'similar', idx === g.best ? 1 : 0, this.selections.get(item.id) || 'undecided', `"${item.src}"`, item.hash64, Math.round(item.blur), isExact].join(','));
            });
        });

        const blob = new Blob([rows.join('\n')], { type: 'text/csv' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = CONFIG.EXPORT_FILENAME;
        a.click();
        URL.revokeObjectURL(a.href);
    }

    async clearDatabase() {
        if (!confirm('Delete all scanned data and selections?')) return;
        localStorage.removeItem('gpd-selections');
        await Database.clearAll();
        location.reload();
    }

    showHelp() {
        const modal = document.createElement('div');
        modal.className = 'gpd-modal';
        modal.innerHTML = `
            <div class="gpd-modal-content">
                <h3>🔍 How to Use</h3>
                <ol>
                    <li><strong>Browse & Scan</strong> - Scroll through Google Photos. Duplicates are detected automatically from visible thumbnails.</li>
                    <li><strong>Open Panel</strong> - Click the 🔍 button to see groups of duplicate photos.</li>
                    <li><strong>Compare Photos</strong> - Click any photo to open it in Google Photos. File size, resolution, and albums will be captured automatically. Hover the ℹ icon to see details.</li>
                    <li><strong>Mark for Deletion</strong> - Use Keep/Delete buttons to mark photos. This does NOT delete them - it just flags them.</li>
                    <li><strong>Review Selections</strong> - Use the "Marked Keep" or "Marked Delete" filter to see all your selections.</li>
                    <li><strong>Delete Manually</strong> - Open each photo marked "DELETE" in Google Photos and delete it using the trash icon 🗑️</li>
                </ol>

                <h4>⚡ Quick Actions</h4>
                <ul>
                    <li><strong>Keep First</strong> - Marks first photo to keep, others for deletion</li>
                    <li><strong>Auto-Select</strong> - Does "Keep First" for all visible groups</li>
                    <li><strong>Export CSV</strong> - Download a list of all photos with your selections</li>
                </ul>

                <h4>📊 Photo Info</h4>
                <p>Click any photo to open it in Google Photos. The extension captures file size, resolution, and album information automatically. Hover the <strong>ℹ</strong> icon on any photo to see all captured details.</p>

                <h4>📋 Group Types</h4>
                <ul>
                    <li><strong>✓ Same File</strong> - Same photo appearing in multiple places (usually safe to ignore)</li>
                    <li><strong>🔶 Identical</strong> - Different files that look exactly the same (true duplicates)</li>
                    <li><strong>⚠️ Similar</strong> - Photos that look similar but may differ (review carefully)</li>
                </ul>

                <h4>⚠️ Important</h4>
                <p style="color: #c62828;">This extension helps you <strong>identify</strong> duplicates. To actually delete photos, you must delete them manually in Google Photos using the trash icon.</p>

                <button class="gpd-btn primary" style="width:100%;margin-top:16px;">Got it!</button>
            </div>
        `;
        modal.addEventListener('click', (e) => { if (e.target === modal || e.target.tagName === 'BUTTON') modal.remove(); });
        document.body.appendChild(modal);
    }
}

// ==================== MAIN APP ====================
class App {
    constructor() {
        this.scanner = null;
        this.ui = null;
    }

    async init() {
        const existing = await Database.getAllItems();
        stats.dbItems = existing.length;
        stats.processed = existing.length;

        this.ui = new UIController();
        this.ui.initialize();

        this.scanner = new ImageScanner();
        this.scanner.onProgress((p) => {
            this.ui.updateProgress(p);
            // Only update badge when queue is empty (avoids stutter)
            if (p.queued === 0) {
                this.ui.updateBadge();
            }
        });
        this.scanner.start();

        // Start watching for photo detail views to capture metadata
        this.startMetadataWatcher();

        await this.ui.updateBadge();

        if (existing.length > 0) {
            log.info(`Ready: ${existing.length} photos in database`);
        }
    }

    startMetadataWatcher() {
        // Watch for URL changes to detect when viewing a photo detail page
        let lastUrl = '';
        let metadataTimeout = null;
        let lastScrapedUrl = '';

        const scrapeAndSaveMetadata = async (url) => {
            // Don't scrape the same URL twice
            if (url === lastScrapedUrl) return;

            try {
                log.debug('Attempting to scrape metadata from:', url.substring(0, 60));
                const metadata = await MetadataScraper.scrapeCurrentPhoto();
                if (!metadata) {
                    log.debug('No metadata found on page');
                    return;
                }

                // Extract photo ID from URL - handle various formats
                const match = url.match(/\/photo\/([A-Za-z0-9_-]+)/);
                if (!match) {
                    log.debug('Could not extract photo ID from URL');
                    return;
                }
                const photoId = match[1];
                log.debug('Looking for photo ID:', photoId);

                // Find matching item in database
                const items = await Database.getAllItems();
                let matchingItem = null;

                // Try multiple matching strategies
                for (const item of items) {
                    // Match by photoLink
                    if (item.photoLink && item.photoLink.includes(photoId)) {
                        matchingItem = item;
                        break;
                    }
                    // Match by item ID
                    if (item.id && item.id.includes(photoId)) {
                        matchingItem = item;
                        break;
                    }
                    // Match by baseId
                    if (item.baseId && item.baseId.includes(photoId)) {
                        matchingItem = item;
                        break;
                    }
                }

                if (matchingItem) {
                    await Database.updateItemMetadata(matchingItem.id, metadata);
                    lastScrapedUrl = url;
                    log.success(`Captured metadata: ${metadata.fileSize || ''} ${metadata.resolution || ''} ${metadata.filename || ''}`);
                } else {
                    log.debug('No matching item found in database for photo ID:', photoId);
                }
            } catch (e) {
                log.warn('Metadata scrape failed:', e.message);
            }
        };

        const checkForPhotoView = async (forceCheck = false) => {
            const url = location.href;
            if (!forceCheck && url === lastUrl) return;
            lastUrl = url;

            // Check if we're on a photo detail page (URL contains /photo/)
            if (!url.includes('/photo/')) return;

            // Clear any pending metadata fetch
            if (metadataTimeout) clearTimeout(metadataTimeout);

            // Wait for info panel to load, then scrape metadata
            metadataTimeout = setTimeout(() => scrapeAndSaveMetadata(url), 2000);
        };

        // Check immediately if we're already on a photo page
        if (location.href.includes('/photo/')) {
            setTimeout(() => checkForPhotoView(true), 2000);
        }

        // Use MutationObserver to detect SPA navigation
        const observer = new MutationObserver(() => {
            if (location.href !== lastUrl) {
                checkForPhotoView();
            }
        });
        observer.observe(document.body, { childList: true, subtree: true });

        // Also check on popstate (back/forward navigation)
        window.addEventListener('popstate', () => checkForPhotoView());

        // Periodic check every 3 seconds when on a photo page (in case observer misses it)
        setInterval(() => {
            if (location.href.includes('/photo/') && location.href !== lastScrapedUrl) {
                checkForPhotoView(true);
            }
        }, 3000);
    }
}

// ==================== INIT ====================
if (window.location.hostname.includes('photos.google.com')) {
    const app = new App();
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => app.init());
    } else {
        app.init();
    }
}
