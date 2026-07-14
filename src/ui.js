/**
 * UI Controller for GPhotos Dedupe extension
 * Manages the floating button, panel, and user interactions
 * Enhanced version with bulk actions, progress tracking, and better UX
 */

import { CONFIG } from './config.js';
import { Database } from './utils/database.js';
import { Clustering } from './utils/clustering.js';

/**
 * UI Controller class
 */
export class UIController {
    constructor() {
        this.isInitialized = false;
        this.isPanelVisible = false;
        this.currentGroups = null;
        this.currentItems = null;
        this.selections = new Map(); // itemId -> action (keep/delete/undecided)
        this.viewMode = CONFIG.VIEW_MODES.GRID;
        this.sortOrder = CONFIG.SORT_OPTIONS.SIZE_DESC;
        this.filterText = '';
        this.scanProgress = { processed: 0, queued: 0, total: 0 };
        this.isScanning = false;
        this.expandedGroups = new Set();
    }

    /**
     * Initializes the UI components
     */
    initialize() {
        if (this.isInitialized) return;

        this.injectStyles();
        this.createFAB();
        this.createPanel();
        this.attachEventListeners();
        this.loadSelections();
        this.isInitialized = true;
    }

    /**
     * Injects enhanced CSS styles
     */
    injectStyles() {
        if (document.getElementById('gpd-enhanced-styles')) return;

        const style = document.createElement('style');
        style.id = 'gpd-enhanced-styles';
        style.textContent = `
            /* Enhanced Panel Styles */
            #gpd-panel {
                position: fixed;
                right: 16px;
                bottom: 84px;
                width: 520px !important;
                max-width: calc(100vw - 32px);
                max-height: 85vh !important;
                display: none;
                flex-direction: column;
                background: #fff;
                border: 1px solid #dadce0;
                border-radius: 12px;
                box-shadow: 0 6px 24px rgba(0, 0, 0, 0.18), 0 2px 8px rgba(0, 0, 0, 0.12);
                z-index: 2147483647;
                overflow: hidden;
            }

            #gpd-panel.visible {
                display: flex !important;
            }

            /* FAB Styles */
            #gpd-fab {
                position: fixed;
                right: 16px;
                bottom: 16px;
                z-index: 2147483647;
            }

            #gpd-fab button {
                width: 56px;
                height: 56px;
                border-radius: 50%;
                border: none;
                box-shadow: 0 2px 8px rgba(0, 0, 0, 0.2), 0 4px 16px rgba(0, 0, 0, 0.1);
                background: linear-gradient(135deg, #1a73e8 0%, #1557b0 100%);
                color: #fff;
                position: relative;
                cursor: pointer;
                transition: all 0.2s ease;
                display: flex;
                align-items: center;
                justify-content: center;
            }

            #gpd-fab button:hover {
                box-shadow: 0 4px 12px rgba(0, 0, 0, 0.3), 0 6px 20px rgba(0, 0, 0, 0.15);
                transform: translateY(-2px);
            }

            #gpd-fab .badge {
                position: absolute;
                top: -6px;
                right: -6px;
                min-width: 22px;
                height: 22px;
                border-radius: 12px;
                background: #ea4335;
                color: #fff;
                font: 700 12px/22px system-ui, -apple-system, sans-serif;
                text-align: center;
                padding: 0 6px;
                box-shadow: 0 2px 4px rgba(0, 0, 0, 0.2);
            }

            #gpd-fab .scanning-indicator {
                position: absolute;
                bottom: -2px;
                right: -2px;
                width: 14px;
                height: 14px;
                border-radius: 50%;
                background: #34a853;
                border: 2px solid white;
                animation: pulse 1.5s infinite;
            }

            @keyframes pulse {
                0%, 100% { opacity: 1; }
                50% { opacity: 0.5; }
            }

            /* Header with stats */
            #gpd-header {
                padding: 16px;
                background: linear-gradient(135deg, #1a73e8 0%, #1557b0 100%);
                color: white;
                border-radius: 12px 12px 0 0;
            }

            #gpd-header h2 {
                margin: 0 0 8px 0;
                font-size: 18px;
                font-weight: 600;
                display: flex;
                align-items: center;
                justify-content: space-between;
            }

            #gpd-header .close-btn {
                background: rgba(255,255,255,0.2);
                border: none;
                color: white;
                width: 32px;
                height: 32px;
                border-radius: 50%;
                cursor: pointer;
                font-size: 18px;
                display: flex;
                align-items: center;
                justify-content: center;
            }

            #gpd-header .close-btn:hover {
                background: rgba(255,255,255,0.3);
            }

            /* Stats row */
            #gpd-stats {
                display: grid;
                grid-template-columns: repeat(3, 1fr);
                gap: 12px;
                margin-top: 12px;
            }

            .stat-card {
                background: rgba(255,255,255,0.15);
                padding: 10px;
                border-radius: 8px;
                text-align: center;
            }

            .stat-value {
                font-size: 24px;
                font-weight: 700;
            }

            .stat-label {
                font-size: 11px;
                opacity: 0.9;
                text-transform: uppercase;
                letter-spacing: 0.5px;
            }

            /* Progress bar */
            #gpd-progress {
                background: #f1f3f4;
                padding: 12px 16px;
                border-bottom: 1px solid #e8eaed;
            }

            #gpd-progress.hidden {
                display: none;
            }

            #gpd-progress-bar {
                height: 4px;
                background: #e8eaed;
                border-radius: 2px;
                overflow: hidden;
                margin-bottom: 6px;
            }

            #gpd-progress-bar .fill {
                height: 100%;
                background: linear-gradient(90deg, #1a73e8, #34a853);
                border-radius: 2px;
                transition: width 0.3s ease;
            }

            #gpd-progress-text {
                font-size: 12px;
                color: #5f6368;
                display: flex;
                justify-content: space-between;
            }

            /* Toolbar */
            #gpd-toolbar {
                display: flex;
                gap: 8px;
                padding: 12px 16px;
                background: #f8f9fa;
                border-bottom: 1px solid #e8eaed;
                flex-wrap: wrap;
                align-items: center;
            }

            #gpd-toolbar select,
            #gpd-toolbar input {
                padding: 8px 12px;
                border: 1px solid #dadce0;
                border-radius: 6px;
                font-size: 13px;
                background: white;
            }

            #gpd-toolbar select:focus,
            #gpd-toolbar input:focus {
                outline: none;
                border-color: #1a73e8;
            }

            #gpd-filter {
                flex: 1;
                min-width: 120px;
            }

            .toolbar-btn {
                padding: 8px 14px;
                border: 1px solid #dadce0;
                background: white;
                border-radius: 6px;
                cursor: pointer;
                font-size: 13px;
                display: flex;
                align-items: center;
                gap: 6px;
                transition: all 0.2s;
            }

            .toolbar-btn:hover {
                background: #f1f3f4;
                border-color: #1a73e8;
            }

            .toolbar-btn.primary {
                background: #1a73e8;
                color: white;
                border-color: #1a73e8;
            }

            .toolbar-btn.primary:hover {
                background: #1557b0;
            }

            .toolbar-btn.success {
                background: #34a853;
                color: white;
                border-color: #34a853;
            }

            .toolbar-btn.danger {
                background: #ea4335;
                color: white;
                border-color: #ea4335;
            }

            /* Groups list */
            #gpd-list {
                flex: 1;
                overflow-y: auto;
                padding: 12px;
            }

            /* Group card */
            .gpd-group {
                background: white;
                border: 1px solid #e8eaed;
                border-radius: 12px;
                margin-bottom: 12px;
                overflow: hidden;
                transition: box-shadow 0.2s;
            }

            .gpd-group:hover {
                box-shadow: 0 2px 8px rgba(0,0,0,0.1);
            }

            .gpd-group-header {
                display: flex;
                align-items: center;
                justify-content: space-between;
                padding: 12px 16px;
                background: #f8f9fa;
                cursor: pointer;
                user-select: none;
            }

            .gpd-group-header:hover {
                background: #f1f3f4;
            }

            .gpd-group-title {
                font-weight: 600;
                color: #202124;
                display: flex;
                align-items: center;
                gap: 8px;
            }

            .gpd-group-title .expand-icon {
                transition: transform 0.2s;
            }

            .gpd-group-title .count {
                background: #e8eaed;
                padding: 2px 8px;
                border-radius: 12px;
                font-size: 12px;
                color: #5f6368;
            }

            .gpd-group-actions {
                display: flex;
                gap: 8px;
            }

            .gpd-group-actions button {
                padding: 6px 12px;
                border: 1px solid #dadce0;
                background: white;
                border-radius: 6px;
                font-size: 12px;
                cursor: pointer;
                transition: all 0.2s;
            }

            .gpd-group-actions button:hover {
                border-color: #1a73e8;
                color: #1a73e8;
            }

            .gpd-group-actions .keep-best {
                background: #e6f4ea;
                border-color: #34a853;
                color: #137333;
            }

            .gpd-group-body {
                padding: 16px;
                display: none;
            }

            .gpd-group.expanded .gpd-group-body {
                display: block;
            }

            .gpd-group.expanded .expand-icon {
                transform: rotate(180deg);
            }

            /* Image grid within group */
            .gpd-row {
                display: grid;
                grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
                gap: 12px;
            }

            /* Image item */
            .gpd-item {
                position: relative;
                border-radius: 8px;
                overflow: hidden;
                background: #f8f9fa;
                border: 3px solid transparent;
                transition: all 0.2s;
            }

            .gpd-item.selected-keep {
                border-color: #34a853;
            }

            .gpd-item.selected-delete {
                border-color: #ea4335;
            }

            .gpd-item.is-best {
                box-shadow: 0 0 0 3px #34a853, 0 2px 8px rgba(52, 168, 83, 0.3);
            }

            .gpd-item img {
                width: 100%;
                aspect-ratio: 1;
                object-fit: cover;
                display: block;
                cursor: pointer;
            }

            .gpd-item img:hover {
                opacity: 0.9;
            }

            /* Item overlay */
            .gpd-item-overlay {
                position: absolute;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: linear-gradient(to bottom, rgba(0,0,0,0.5) 0%, transparent 40%, transparent 60%, rgba(0,0,0,0.7) 100%);
                opacity: 0;
                transition: opacity 0.2s;
                pointer-events: none;
            }

            .gpd-item:hover .gpd-item-overlay {
                opacity: 1;
            }

            /* Item badges */
            .gpd-item-badge {
                position: absolute;
                top: 8px;
                left: 8px;
                padding: 4px 8px;
                border-radius: 4px;
                font-size: 10px;
                font-weight: 600;
                text-transform: uppercase;
                letter-spacing: 0.5px;
            }

            .gpd-item-badge.best {
                background: #34a853;
                color: white;
            }

            .gpd-item-badge.keep {
                background: #34a853;
                color: white;
            }

            .gpd-item-badge.delete {
                background: #ea4335;
                color: white;
            }

            /* Item action buttons */
            .gpd-item-actions {
                position: absolute;
                bottom: 8px;
                left: 8px;
                right: 8px;
                display: flex;
                gap: 4px;
                opacity: 0;
                transition: opacity 0.2s;
            }

            .gpd-item:hover .gpd-item-actions {
                opacity: 1;
            }

            .gpd-item-actions button {
                flex: 1;
                padding: 6px;
                border: none;
                border-radius: 4px;
                font-size: 11px;
                font-weight: 500;
                cursor: pointer;
                transition: all 0.2s;
            }

            .gpd-item-actions .keep-btn {
                background: rgba(52, 168, 83, 0.9);
                color: white;
            }

            .gpd-item-actions .delete-btn {
                background: rgba(234, 67, 53, 0.9);
                color: white;
            }

            .gpd-item-actions .view-btn {
                background: rgba(26, 115, 232, 0.9);
                color: white;
            }

            /* Item metadata */
            .gpd-item-meta {
                position: absolute;
                top: 8px;
                right: 8px;
                display: flex;
                flex-direction: column;
                gap: 4px;
                align-items: flex-end;
            }

            .gpd-quality-badge {
                background: rgba(0,0,0,0.6);
                color: white;
                padding: 3px 6px;
                border-radius: 4px;
                font-size: 10px;
            }

            /* Bottom actions */
            #gpd-actions {
                display: flex;
                gap: 8px;
                padding: 16px;
                background: #f8f9fa;
                border-top: 1px solid #e8eaed;
                flex-wrap: wrap;
            }

            #gpd-actions button {
                flex: 1;
                min-width: 100px;
            }

            /* Summary bar */
            .gpd-summary {
                padding: 12px 16px;
                background: #e8f0fe;
                border-bottom: 1px solid #d2e3fc;
                font-size: 13px;
                color: #1967d2;
                display: flex;
                justify-content: space-between;
                align-items: center;
            }

            /* Empty state */
            .gpd-empty {
                text-align: center;
                padding: 48px 24px;
                color: #5f6368;
            }

            .gpd-empty-icon {
                font-size: 48px;
                margin-bottom: 16px;
            }

            .gpd-empty h3 {
                margin: 0 0 8px 0;
                color: #202124;
            }

            .gpd-empty p {
                margin: 0;
                font-size: 14px;
            }

            /* Tooltip */
            .gpd-tooltip {
                position: relative;
            }

            .gpd-tooltip::after {
                content: attr(data-tooltip);
                position: absolute;
                bottom: 100%;
                left: 50%;
                transform: translateX(-50%);
                padding: 6px 10px;
                background: #333;
                color: white;
                font-size: 12px;
                border-radius: 4px;
                white-space: nowrap;
                opacity: 0;
                visibility: hidden;
                transition: all 0.2s;
            }

            .gpd-tooltip:hover::after {
                opacity: 1;
                visibility: visible;
            }

            /* Help modal */
            .gpd-modal-overlay {
                position: fixed;
                top: 0;
                left: 0;
                right: 0;
                bottom: 0;
                background: rgba(0,0,0,0.5);
                z-index: 2147483648;
                display: flex;
                align-items: center;
                justify-content: center;
            }

            .gpd-modal {
                background: white;
                border-radius: 12px;
                max-width: 500px;
                max-height: 80vh;
                overflow: auto;
                padding: 24px;
            }

            .gpd-modal h3 {
                margin: 0 0 16px 0;
            }

            .gpd-modal ul {
                padding-left: 20px;
            }

            .gpd-modal li {
                margin-bottom: 8px;
            }

            /* Scrollbar styling */
            #gpd-list::-webkit-scrollbar {
                width: 8px;
            }

            #gpd-list::-webkit-scrollbar-track {
                background: #f1f3f4;
            }

            #gpd-list::-webkit-scrollbar-thumb {
                background: #dadce0;
                border-radius: 4px;
            }

            #gpd-list::-webkit-scrollbar-thumb:hover {
                background: #bdc1c6;
            }
        `;
        document.head.appendChild(style);
    }

    /**
     * Creates the floating action button
     */
    createFAB() {
        if (document.getElementById(CONFIG.UI_IDS.fab)) return;

        const fab = document.createElement('div');
        fab.id = CONFIG.UI_IDS.fab;
        fab.innerHTML = `
            <button id="${CONFIG.UI_IDS.button}" title="GPhotos Dedupe - Click to review duplicates">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                    <path d="M4 6H2v14c0 1.1.9 2 2 2h14v-2H4V6zm16-4H8c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V4c0-1.1-.9-2-2-2zm0 14H8V4h12v12zm-6-1h2v-5h3l-4-4-4 4h3z"/>
                </svg>
                <span class="badge" id="${CONFIG.UI_IDS.badge}" style="display:none">0</span>
                <span class="scanning-indicator" id="gpd-scanning" style="display:none"></span>
            </button>
        `;

        document.documentElement.appendChild(fab);
    }

    /**
     * Creates the enhanced duplicate review panel
     */
    createPanel() {
        if (document.getElementById(CONFIG.UI_IDS.panel)) return;

        const panel = document.createElement('div');
        panel.id = CONFIG.UI_IDS.panel;
        panel.innerHTML = `
            <!-- Header -->
            <div id="${CONFIG.UI_IDS.header}">
                <h2>
                    <span>🔍 Duplicate Photos</span>
                    <button class="close-btn" id="${CONFIG.UI_IDS.closeBtn}" title="Close">✕</button>
                </h2>
                <div id="${CONFIG.UI_IDS.stats}">
                    <div class="stat-card">
                        <div class="stat-value" id="gpd-stat-groups">0</div>
                        <div class="stat-label">Duplicate Groups</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-value" id="gpd-stat-photos">0</div>
                        <div class="stat-label">Total Duplicates</div>
                    </div>
                    <div class="stat-card">
                        <div class="stat-value" id="gpd-stat-deletable">0</div>
                        <div class="stat-label">Can Remove</div>
                    </div>
                </div>
            </div>

            <!-- Progress -->
            <div id="${CONFIG.UI_IDS.progress}" class="hidden">
                <div id="${CONFIG.UI_IDS.progressBar}">
                    <div class="fill" style="width: 0%"></div>
                </div>
                <div id="${CONFIG.UI_IDS.progressText}">
                    <span>Scanning photos...</span>
                    <span id="gpd-progress-count">0 / 0</span>
                </div>
            </div>

            <!-- Summary bar for selections -->
            <div class="gpd-summary" id="gpd-summary" style="display: none;">
                <span id="gpd-summary-text">No photos selected</span>
                <button class="toolbar-btn" id="gpd-clear-selections">Clear Selections</button>
            </div>

            <!-- Toolbar -->
            <div id="${CONFIG.UI_IDS.toolbar}">
                <select id="${CONFIG.UI_IDS.sortSelect}" title="Sort groups">
                    <option value="size-desc">Most Duplicates</option>
                    <option value="size-asc">Fewest Duplicates</option>
                    <option value="quality-desc">Best Quality First</option>
                    <option value="date-desc">Newest First</option>
                    <option value="date-asc">Oldest First</option>
                </select>
                <button class="toolbar-btn primary" id="${CONFIG.UI_IDS.autoSelectBtn}" title="Auto-select duplicates to delete, keeping the best quality photo in each group">
                    ⚡ Auto-Select
                </button>
                <button class="toolbar-btn" id="${CONFIG.UI_IDS.helpBtn}" title="Help">
                    ❓
                </button>
            </div>

            <!-- Groups list -->
            <div id="${CONFIG.UI_IDS.list}"></div>

            <!-- Bottom actions -->
            <div id="${CONFIG.UI_IDS.actions}">
                <button class="toolbar-btn" id="${CONFIG.UI_IDS.exportBtn}" title="Export list of duplicates to CSV">
                    📊 Export CSV
                </button>
                <button class="toolbar-btn danger" id="${CONFIG.UI_IDS.clearBtn}" title="Clear all scanned data">
                    🗑️ Reset Data
                </button>
            </div>
        `;

        document.documentElement.appendChild(panel);
    }

    /**
     * Attaches event listeners to UI elements
     */
    attachEventListeners() {
        // FAB button click
        const fabBtn = document.getElementById(CONFIG.UI_IDS.button);
        if (fabBtn) {
            fabBtn.addEventListener('click', () => this.togglePanel());
        }

        // Close button
        const closeBtn = document.getElementById(CONFIG.UI_IDS.closeBtn);
        if (closeBtn) {
            closeBtn.addEventListener('click', () => this.hidePanel());
        }

        // Export button
        const exportBtn = document.getElementById(CONFIG.UI_IDS.exportBtn);
        if (exportBtn) {
            exportBtn.addEventListener('click', () => this.exportGroups());
        }

        // Clear button
        const clearBtn = document.getElementById(CONFIG.UI_IDS.clearBtn);
        if (clearBtn) {
            clearBtn.addEventListener('click', () => this.clearDatabase());
        }

        // Auto-select button
        const autoSelectBtn = document.getElementById(CONFIG.UI_IDS.autoSelectBtn);
        if (autoSelectBtn) {
            autoSelectBtn.addEventListener('click', () => this.autoSelectDuplicates());
        }

        // Sort dropdown
        const sortSelect = document.getElementById(CONFIG.UI_IDS.sortSelect);
        if (sortSelect) {
            sortSelect.addEventListener('change', (e) => {
                this.sortOrder = e.target.value;
                this.renderGroups();
            });
        }

        // Help button
        const helpBtn = document.getElementById(CONFIG.UI_IDS.helpBtn);
        if (helpBtn) {
            helpBtn.addEventListener('click', () => this.showHelp());
        }

        // Clear selections button
        const clearSelectionsBtn = document.getElementById('gpd-clear-selections');
        if (clearSelectionsBtn) {
            clearSelectionsBtn.addEventListener('click', () => this.clearSelections());
        }

        // Keyboard shortcuts
        document.addEventListener('keydown', (e) => {
            if (e.key === 'Escape' && this.isPanelVisible) {
                this.hidePanel();
            }
        });
    }

    /**
     * Toggles panel visibility
     */
    togglePanel() {
        if (this.isPanelVisible) {
            this.hidePanel();
        } else {
            this.showPanel();
        }
    }

    /**
     * Shows the panel with duplicate groups
     */
    async showPanel() {
        const panel = document.getElementById(CONFIG.UI_IDS.panel);
        if (!panel) return;

        // Compute groups
        const items = await Database.getAllItems();
        const result = Clustering.computeGroups(items);

        this.currentItems = result.items;
        this.currentGroups = result.groups;

        // Update stats
        this.updateStats();

        // Render groups
        this.renderGroups();

        // Show panel
        panel.classList.add('visible');
        this.isPanelVisible = true;
    }

    /**
     * Hides the panel
     */
    hidePanel() {
        const panel = document.getElementById(CONFIG.UI_IDS.panel);
        if (panel) {
            panel.classList.remove('visible');
            this.isPanelVisible = false;
        }
    }

    /**
     * Updates statistics in the header
     */
    updateStats() {
        if (!this.currentGroups) return;

        const groupCount = this.currentGroups.length;
        let totalDuplicates = 0;
        let deletableCount = 0;

        this.currentGroups.forEach(group => {
            totalDuplicates += group.ids.length;
            deletableCount += group.ids.length - 1; // All except best
        });

        const statGroups = document.getElementById('gpd-stat-groups');
        const statPhotos = document.getElementById('gpd-stat-photos');
        const statDeletable = document.getElementById('gpd-stat-deletable');

        if (statGroups) statGroups.textContent = groupCount.toLocaleString();
        if (statPhotos) statPhotos.textContent = totalDuplicates.toLocaleString();
        if (statDeletable) statDeletable.textContent = deletableCount.toLocaleString();
    }

    /**
     * Renders the duplicate groups in the list
     */
    renderGroups() {
        const list = document.getElementById(CONFIG.UI_IDS.list);
        if (!list) return;

        list.innerHTML = '';

        if (!this.currentGroups || this.currentGroups.length === 0) {
            list.innerHTML = `
                <div class="gpd-empty">
                    <div class="gpd-empty-icon">📷</div>
                    <h3>No duplicates found yet</h3>
                    <p>Keep scrolling through your photos. The extension will automatically detect duplicates as you browse.</p>
                </div>
            `;
            return;
        }

        // Sort groups
        const sortedGroups = this.getSortedGroups();

        sortedGroups.forEach((group, groupIndex) => {
            const groupDiv = this.createGroupElement(group, groupIndex);
            list.appendChild(groupDiv);
        });

        this.updateSelectionSummary();
    }

    /**
     * Gets sorted groups based on current sort order
     */
    getSortedGroups() {
        if (!this.currentGroups) return [];

        const groups = [...this.currentGroups];

        switch (this.sortOrder) {
            case CONFIG.SORT_OPTIONS.SIZE_DESC:
                groups.sort((a, b) => b.ids.length - a.ids.length);
                break;
            case CONFIG.SORT_OPTIONS.SIZE_ASC:
                groups.sort((a, b) => a.ids.length - b.ids.length);
                break;
            case CONFIG.SORT_OPTIONS.QUALITY_DESC:
                groups.sort((a, b) => {
                    const blurA = this.currentItems[a.best].blur;
                    const blurB = this.currentItems[b.best].blur;
                    return blurB - blurA;
                });
                break;
            case CONFIG.SORT_OPTIONS.DATE_DESC:
                groups.sort((a, b) => {
                    const tsA = this.currentItems[a.ids[0]].ts;
                    const tsB = this.currentItems[b.ids[0]].ts;
                    return tsB - tsA;
                });
                break;
            case CONFIG.SORT_OPTIONS.DATE_ASC:
                groups.sort((a, b) => {
                    const tsA = this.currentItems[a.ids[0]].ts;
                    const tsB = this.currentItems[b.ids[0]].ts;
                    return tsA - tsB;
                });
                break;
        }

        return groups;
    }

    /**
     * Creates a DOM element for a duplicate group
     */
    createGroupElement(group, groupIndex) {
        const groupDiv = document.createElement('div');
        groupDiv.className = 'gpd-group';
        groupDiv.dataset.groupIndex = groupIndex;

        if (this.expandedGroups.has(groupIndex)) {
            groupDiv.classList.add('expanded');
        }

        const bestItem = this.currentItems[group.best];

        // Header
        const header = document.createElement('div');
        header.className = 'gpd-group-header';
        header.innerHTML = `
            <div class="gpd-group-title">
                <span class="expand-icon">▼</span>
                Group ${groupIndex + 1}
                <span class="count">${group.ids.length} photos</span>
            </div>
            <div class="gpd-group-actions">
                <button class="keep-best" data-action="keep-best" data-group="${groupIndex}" title="Keep best quality, mark others for deletion">
                    ✓ Keep Best
                </button>
            </div>
        `;

        header.addEventListener('click', (e) => {
            if (e.target.closest('button')) return;
            this.toggleGroup(groupIndex);
        });

        // Keep best button
        header.querySelector('[data-action="keep-best"]').addEventListener('click', (e) => {
            e.stopPropagation();
            this.keepBestInGroup(group, groupIndex);
        });

        // Body with images
        const body = document.createElement('div');
        body.className = 'gpd-group-body';

        const row = document.createElement('div');
        row.className = 'gpd-row';

        group.ids.forEach((itemIndex) => {
            const item = this.currentItems[itemIndex];
            const isBest = itemIndex === group.best;
            const selection = this.selections.get(item.id);

            const itemDiv = document.createElement('div');
            itemDiv.className = 'gpd-item';
            if (isBest) itemDiv.classList.add('is-best');
            if (selection === CONFIG.ACTIONS.KEEP) itemDiv.classList.add('selected-keep');
            if (selection === CONFIG.ACTIONS.DELETE) itemDiv.classList.add('selected-delete');

            const qualityPercent = Math.min(100, Math.round((item.blur / bestItem.blur) * 100));

            itemDiv.innerHTML = `
                <img src="${item.src}" alt="Duplicate photo" loading="lazy" title="Click to view in Google Photos">
                <div class="gpd-item-overlay"></div>
                ${isBest ? '<div class="gpd-item-badge best">★ BEST</div>' : ''}
                ${selection === CONFIG.ACTIONS.KEEP && !isBest ? '<div class="gpd-item-badge keep">KEEP</div>' : ''}
                ${selection === CONFIG.ACTIONS.DELETE ? '<div class="gpd-item-badge delete">DELETE</div>' : ''}
                <div class="gpd-item-meta">
                    <span class="gpd-quality-badge" title="Quality score">${qualityPercent}%</span>
                </div>
                <div class="gpd-item-actions">
                    <button class="keep-btn" data-action="keep" title="Keep this photo">Keep</button>
                    <button class="delete-btn" data-action="delete" title="Mark for deletion">Delete</button>
                    <button class="view-btn" data-action="view" title="View in Google Photos">View</button>
                </div>
            `;

            // Image click - view in Google Photos
            itemDiv.querySelector('img').addEventListener('click', () => {
                this.viewPhoto(item);
            });

            // Action buttons
            itemDiv.querySelector('[data-action="keep"]').addEventListener('click', (e) => {
                e.stopPropagation();
                this.setSelection(item.id, CONFIG.ACTIONS.KEEP, itemDiv);
            });

            itemDiv.querySelector('[data-action="delete"]').addEventListener('click', (e) => {
                e.stopPropagation();
                this.setSelection(item.id, CONFIG.ACTIONS.DELETE, itemDiv);
            });

            itemDiv.querySelector('[data-action="view"]').addEventListener('click', (e) => {
                e.stopPropagation();
                this.viewPhoto(item);
            });

            row.appendChild(itemDiv);
        });

        body.appendChild(row);
        groupDiv.appendChild(header);
        groupDiv.appendChild(body);

        return groupDiv;
    }

    /**
     * Toggles group expansion
     */
    toggleGroup(groupIndex) {
        if (this.expandedGroups.has(groupIndex)) {
            this.expandedGroups.delete(groupIndex);
        } else {
            this.expandedGroups.add(groupIndex);
        }

        const groupDiv = document.querySelector(`.gpd-group[data-group-index="${groupIndex}"]`);
        if (groupDiv) {
            groupDiv.classList.toggle('expanded');
        }
    }

    /**
     * Sets a selection for an item
     */
    setSelection(itemId, action, itemDiv) {
        // Toggle if already selected with same action
        if (this.selections.get(itemId) === action) {
            this.selections.delete(itemId);
            itemDiv.classList.remove('selected-keep', 'selected-delete');
            this.updateItemBadge(itemDiv, null);
        } else {
            this.selections.set(itemId, action);
            itemDiv.classList.remove('selected-keep', 'selected-delete');
            if (action === CONFIG.ACTIONS.KEEP) {
                itemDiv.classList.add('selected-keep');
            } else if (action === CONFIG.ACTIONS.DELETE) {
                itemDiv.classList.add('selected-delete');
            }
            this.updateItemBadge(itemDiv, action);
        }

        this.saveSelections();
        this.updateSelectionSummary();
    }

    /**
     * Updates item badge after selection
     */
    updateItemBadge(itemDiv, action) {
        // Remove existing non-best badges
        const existingBadges = itemDiv.querySelectorAll('.gpd-item-badge:not(.best)');
        existingBadges.forEach(b => b.remove());

        if (action === CONFIG.ACTIONS.KEEP) {
            const badge = document.createElement('div');
            badge.className = 'gpd-item-badge keep';
            badge.textContent = 'KEEP';
            itemDiv.appendChild(badge);
        } else if (action === CONFIG.ACTIONS.DELETE) {
            const badge = document.createElement('div');
            badge.className = 'gpd-item-badge delete';
            badge.textContent = 'DELETE';
            itemDiv.appendChild(badge);
        }
    }

    /**
     * Keeps best in a group, marks others for deletion
     */
    keepBestInGroup(group, groupIndex) {
        group.ids.forEach(itemIndex => {
            const item = this.currentItems[itemIndex];
            if (itemIndex === group.best) {
                this.selections.set(item.id, CONFIG.ACTIONS.KEEP);
            } else {
                this.selections.set(item.id, CONFIG.ACTIONS.DELETE);
            }
        });

        this.saveSelections();
        this.renderGroups();
    }

    /**
     * Auto-selects all groups (keep best, delete rest)
     */
    autoSelectDuplicates() {
        if (!this.currentGroups) return;

        this.currentGroups.forEach(group => {
            group.ids.forEach(itemIndex => {
                const item = this.currentItems[itemIndex];
                if (itemIndex === group.best) {
                    this.selections.set(item.id, CONFIG.ACTIONS.KEEP);
                } else {
                    this.selections.set(item.id, CONFIG.ACTIONS.DELETE);
                }
            });
        });

        this.saveSelections();
        this.renderGroups();
        this.updateSelectionSummary();
    }

    /**
     * Clears all selections
     */
    clearSelections() {
        this.selections.clear();
        this.saveSelections();
        this.renderGroups();
    }

    /**
     * Updates the selection summary bar
     */
    updateSelectionSummary() {
        const summary = document.getElementById('gpd-summary');
        const summaryText = document.getElementById('gpd-summary-text');
        if (!summary || !summaryText) return;

        let keepCount = 0;
        let deleteCount = 0;

        this.selections.forEach(action => {
            if (action === CONFIG.ACTIONS.KEEP) keepCount++;
            if (action === CONFIG.ACTIONS.DELETE) deleteCount++;
        });

        if (keepCount === 0 && deleteCount === 0) {
            summary.style.display = 'none';
        } else {
            summary.style.display = 'flex';
            summaryText.textContent = `${keepCount} to keep, ${deleteCount} to delete`;
        }
    }

    /**
     * Views a photo in Google Photos
     */
    viewPhoto(item) {
        // Extract photo ID from URL and navigate
        const url = item.src;

        // Try to find the corresponding element on the page
        const img = document.querySelector(`img[src="${url}"]`);
        if (img) {
            // Click the image to open it in the viewer
            img.click();
        } else {
            // Fallback: open in new tab
            window.open(url, '_blank');
        }
    }

    /**
     * Saves selections to localStorage
     */
    saveSelections() {
        const data = Object.fromEntries(this.selections);
        localStorage.setItem('gpd-selections', JSON.stringify(data));
    }

    /**
     * Loads selections from localStorage
     */
    loadSelections() {
        try {
            const data = localStorage.getItem('gpd-selections');
            if (data) {
                const parsed = JSON.parse(data);
                this.selections = new Map(Object.entries(parsed));
            }
        } catch (e) {
            console.debug('Failed to load selections:', e);
        }
    }

    /**
     * Updates the badge count
     */
    async updateBadge() {
        const badge = document.getElementById(CONFIG.UI_IDS.badge);
        if (!badge) return;

        const items = await Database.getAllItems();
        const result = Clustering.computeGroups(items);
        const groupCount = result.groups.length;

        if (groupCount > 0) {
            badge.style.display = 'inline-block';
            badge.textContent = groupCount > 999 ? '999+' : String(groupCount);
        } else {
            badge.style.display = 'none';
        }
    }

    /**
     * Updates scanning progress
     */
    updateProgress(stats) {
        this.scanProgress = stats;

        const progressDiv = document.getElementById(CONFIG.UI_IDS.progress);
        const progressFill = document.querySelector('#gpd-progress-bar .fill');
        const progressCount = document.getElementById('gpd-progress-count');
        const scanningIndicator = document.getElementById('gpd-scanning');

        if (stats.queued > 0) {
            this.isScanning = true;
            if (progressDiv) progressDiv.classList.remove('hidden');
            if (scanningIndicator) scanningIndicator.style.display = 'block';

            const percent = stats.total > 0 ? ((stats.processed / stats.total) * 100) : 0;
            if (progressFill) progressFill.style.width = `${percent}%`;
            if (progressCount) progressCount.textContent = `${stats.processed} / ${stats.total}`;
        } else {
            this.isScanning = false;
            if (progressDiv) progressDiv.classList.add('hidden');
            if (scanningIndicator) scanningIndicator.style.display = 'none';
        }
    }

    /**
     * Exports groups to CSV with selections
     */
    async exportGroups() {
        if (!this.currentItems || !this.currentGroups) {
            const items = await Database.getAllItems();
            const result = Clustering.computeGroups(items);
            this.currentItems = result.items;
            this.currentGroups = result.groups;
        }

        const csv = this.generateCSV();
        this.downloadCSV(csv);
    }

    /**
     * Generates CSV content
     */
    generateCSV() {
        const rows = [CONFIG.CSV_HEADERS];

        this.currentGroups.forEach((group, groupIndex) => {
            group.ids.forEach(itemIndex => {
                const item = this.currentItems[itemIndex];
                const isBest = itemIndex === group.best ? '1' : '0';
                const action = this.selections.get(item.id) || 'undecided';

                rows.push([
                    groupIndex,
                    isBest,
                    action,
                    item.src,
                    item.hash64,
                    Math.round(item.blur)
                ]);
            });
        });

        return rows.map(row =>
            row.map(value => {
                const str = String(value);
                return `"${str.replace(/"/g, '""')}"`;
            }).join(',')
        ).join('\n');
    }

    /**
     * Downloads CSV file
     */
    downloadCSV(content) {
        const blob = new Blob([content], { type: 'text/csv' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = CONFIG.EXPORT_FILENAME;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    }

    /**
     * Shows help modal
     */
    showHelp() {
        const overlay = document.createElement('div');
        overlay.className = 'gpd-modal-overlay';
        overlay.innerHTML = `
            <div class="gpd-modal">
                <h3>🔍 How to Use GPhotos Dedupe</h3>
                <ol>
                    <li><strong>Browse your photos</strong> - The extension scans photos as you scroll through Google Photos.</li>
                    <li><strong>Click the button</strong> - Click the floating button to see detected duplicates.</li>
                    <li><strong>Review groups</strong> - Each group contains photos that look similar. The "BEST" badge shows the highest quality version.</li>
                    <li><strong>Make selections:</strong>
                        <ul>
                            <li><strong>Keep Best</strong> - Automatically marks the best photo to keep and others for deletion</li>
                            <li><strong>Auto-Select</strong> - Does this for ALL groups at once</li>
                            <li>Click individual Keep/Delete buttons for manual control</li>
                        </ul>
                    </li>
                    <li><strong>Export CSV</strong> - Download a list of all duplicates with your selections to review or use with other tools.</li>
                    <li><strong>View photos</strong> - Click any photo to view it in Google Photos.</li>
                </ol>
                <p><strong>Tips:</strong></p>
                <ul>
                    <li>Scroll through your entire library for best results</li>
                    <li>Quality percentage shows how sharp each photo is compared to the best</li>
                    <li>Your selections are saved automatically</li>
                </ul>
                <button class="toolbar-btn primary" style="width: 100%; margin-top: 16px;" onclick="this.closest('.gpd-modal-overlay').remove()">Got it!</button>
            </div>
        `;

        overlay.addEventListener('click', (e) => {
            if (e.target === overlay) overlay.remove();
        });

        document.body.appendChild(overlay);
    }

    /**
     * Clears the database and reloads the page
     */
    async clearDatabase() {
        const confirmed = confirm(
            'This will delete all scanned data and your selections. Continue?'
        );

        if (confirmed) {
            localStorage.removeItem('gpd-selections');
            await Database.clearAll();
            window.location.reload();
        }
    }

    /**
     * Destroys the UI and removes all elements
     */
    destroy() {
        const fab = document.getElementById(CONFIG.UI_IDS.fab);
        const panel = document.getElementById(CONFIG.UI_IDS.panel);
        const styles = document.getElementById('gpd-enhanced-styles');

        if (fab) fab.remove();
        if (panel) panel.remove();
        if (styles) styles.remove();

        this.isInitialized = false;
    }
}
