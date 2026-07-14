/**
 * Background Service Worker for GPhotos Dedupe
 * Handles extension lifecycle, state management, and future background tasks
 */

// Extension installation and updates
chrome.runtime.onInstalled.addListener((details) => {
    const { reason, previousVersion } = details;

    if (reason === 'install') {
        console.log('GPhotos Dedupe: Extension installed');

        // Open welcome page or set default settings
        chrome.storage.local.set({
            installDate: Date.now(),
            version: chrome.runtime.getManifest().version
        });
    } else if (reason === 'update') {
        console.log(`GPhotos Dedupe: Updated from ${previousVersion} to ${chrome.runtime.getManifest().version}`);

        // Handle migration if needed
        handleVersionUpdate(previousVersion);
    }
});

/**
 * Handles version updates and migrations
 * @param {string} previousVersion - Previous version number
 */
async function handleVersionUpdate(previousVersion) {
    // Add migration logic here when needed
    console.log(`Migration from version ${previousVersion} (if needed)`);
}

// Listen for messages from content scripts
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    console.log('Background: Received message', message);

    switch (message.type) {
        case 'GET_STATUS':
            handleGetStatus(sender, sendResponse);
            return true; // Keep channel open for async response

        case 'LOG_ERROR':
            handleLogError(message.data);
            break;

        case 'EXPORT_CSV':
            handleExportCSV(message.data, sendResponse);
            return true;

        default:
            console.warn('Background: Unknown message type', message.type);
    }
});

/**
 * Handles status requests from content scripts
 * @param {Object} sender - Message sender
 * @param {Function} sendResponse - Response callback
 */
async function handleGetStatus(sender, sendResponse) {
    try {
        const status = {
            version: chrome.runtime.getManifest().version,
            timestamp: Date.now()
        };

        sendResponse({ success: true, data: status });
    } catch (error) {
        sendResponse({ success: false, error: error.message });
    }
}

/**
 * Logs errors to the console with context
 * @param {Object} data - Error data
 */
function handleLogError(data) {
    console.error('GPhotos Dedupe Error:', {
        message: data.message,
        stack: data.stack,
        timestamp: Date.now(),
        url: data.url
    });
}

/**
 * Handles CSV export via background script (alternative method)
 * @param {Object} data - CSV data
 * @param {Function} sendResponse - Response callback
 */
function handleExportCSV(data, sendResponse) {
    try {
        // This is an alternative export method that could use chrome.downloads API
        // Currently, CSV export is handled directly in content script
        console.log('CSV export requested via background script');
        sendResponse({ success: true });
    } catch (error) {
        sendResponse({ success: false, error: error.message });
    }
}

// Monitor for tab updates to inject content script if needed
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    // Only act when page is completely loaded
    if (changeInfo.status !== 'complete') return;

    // Check if it's Google Photos
    if (tab.url && tab.url.includes('photos.google.com')) {
        console.log('GPhotos Dedupe: Google Photos page detected');

        // Content script should auto-inject via manifest, but we can verify here
        // or perform additional setup if needed
    }
});

// Handle extension startup (browser launch)
chrome.runtime.onStartup.addListener(() => {
    console.log('GPhotos Dedupe: Browser started, extension active');
});

// Keep service worker alive if needed (for future features)
let keepAliveInterval;

function setupKeepAlive() {
    // Service workers can be terminated after 30 seconds of inactivity
    // This keeps it alive if we need persistent background tasks
    keepAliveInterval = setInterval(() => {
        chrome.runtime.getPlatformInfo(() => {
            // Simple operation to keep worker alive
        });
    }, 20000); // Every 20 seconds
}

// Uncomment if you need persistent background processing
// setupKeepAlive();

// Clean up on shutdown
self.addEventListener('deactivate', () => {
    if (keepAliveInterval) {
        clearInterval(keepAliveInterval);
    }
    console.log('GPhotos Dedupe: Service worker deactivated');
});

console.log('GPhotos Dedupe: Background service worker loaded');
