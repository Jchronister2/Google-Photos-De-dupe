/**
 * Configuration constants for GPhotos Dedupe extension
 * All configurable values are centralized here for easy customization
 */

export const CONFIG = {
    // Database configuration
    DB_NAME: 'gpd-db',
    DB_VERSION: 2,
    STORE_NAME: 'items',
    SELECTIONS_STORE: 'selections',

    // Hashing configuration
    THUMBNAIL_SIZE: 96,          // Size for thumbnail processing
    DHASH_WIDTH: 9,              // dHash grid width
    DHASH_HEIGHT: 8,             // dHash grid height

    // Clustering configuration
    HAMMING_THRESHOLD: 6,        // Maximum Hamming distance for duplicates
    CLUSTERING_WINDOW: 500,      // Maximum items to compare per item (performance)

    // UI configuration
    UI_IDS: {
        fab: 'gpd-fab',
        button: 'gpd-btn',
        badge: 'gpd-badge',
        panel: 'gpd-panel',
        header: 'gpd-header',
        toolbar: 'gpd-toolbar',
        stats: 'gpd-stats',
        progress: 'gpd-progress',
        progressBar: 'gpd-progress-bar',
        progressText: 'gpd-progress-text',
        list: 'gpd-list',
        actions: 'gpd-actions',
        exportBtn: 'gpd-export',
        clearBtn: 'gpd-clear',
        closeBtn: 'gpd-close',
        selectAllBtn: 'gpd-select-all',
        autoSelectBtn: 'gpd-auto-select',
        sortSelect: 'gpd-sort',
        filterInput: 'gpd-filter',
        viewToggle: 'gpd-view-toggle',
        helpBtn: 'gpd-help',
        settingsBtn: 'gpd-settings'
    },

    // Scanner configuration
    SCAN_INTERVAL: 1500,         // Milliseconds between discovery scans
    PROCESS_DELAY: 50,           // Milliseconds between processing items
    OBSERVER_OPTIONS: {
        root: null,
        rootMargin: '0px',
        threshold: 0
    },

    // Image filtering - FIXED: Match BOTH googleusercontent.com AND usercontent.google.com
    // Google Photos uses two different domains:
    //   - lh3.googleusercontent.com (older photos, avatars)
    //   - photos.fife.usercontent.google.com (newer photo grid tiles)
    URL_PATTERN: /\.(googleusercontent\.com|usercontent\.google\.com)/,

    // Export configuration
    EXPORT_FILENAME: 'gphotos_duplicates.csv',
    CSV_HEADERS: ['group_id', 'is_best', 'action', 'src', 'hash64', 'blur'],

    // View options
    VIEW_MODES: {
        GRID: 'grid',
        LIST: 'list'
    },

    // Sort options
    SORT_OPTIONS: {
        SIZE_DESC: 'size-desc',
        SIZE_ASC: 'size-asc',
        QUALITY_DESC: 'quality-desc',
        DATE_DESC: 'date-desc',
        DATE_ASC: 'date-asc'
    },

    // Selection actions
    ACTIONS: {
        KEEP: 'keep',
        DELETE: 'delete',
        UNDECIDED: 'undecided'
    }
};

// Grayscale conversion weights (ITU-R BT.709)
export const GRAYSCALE_WEIGHTS = {
    R: 0.299,
    G: 0.587,
    B: 0.114
};

// Laplacian kernel for blur detection
export const LAPLACIAN_KERNEL = [
    0, -1, 0,
    -1, 4, -1,
    0, -1, 0
];
