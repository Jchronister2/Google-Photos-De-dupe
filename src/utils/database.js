/**
 * IndexedDB wrapper for storing and retrieving photo metadata
 * Provides a clean async interface for database operations
 */

import { CONFIG } from '../config.js';

/**
 * Opens the IndexedDB database and returns a promise
 * @returns {Promise<IDBDatabase>}
 */
function openDatabase() {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(CONFIG.DB_NAME, CONFIG.DB_VERSION);

        request.onupgradeneeded = (event) => {
            const db = event.target.result;

            // Create object store if it doesn't exist
            if (!db.objectStoreNames.contains(CONFIG.STORE_NAME)) {
                const store = db.createObjectStore(CONFIG.STORE_NAME, { keyPath: 'id' });
                store.createIndex('byHash', 'hash64', { unique: false });
                store.createIndex('byTs', 'ts', { unique: false });
            }
        };

        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(new Error(`Database error: ${request.error}`));
    });
}

/**
 * Database manager class for photo metadata
 */
export class Database {
    /**
     * Stores an item in the database
     * @param {Object} item - Item to store {id, src, ts, hash64, blur}
     * @returns {Promise<void>}
     */
    static async putItem(item) {
        const db = await openDatabase();

        try {
            await new Promise((resolve, reject) => {
                const transaction = db.transaction(CONFIG.STORE_NAME, 'readwrite');
                const store = transaction.objectStore(CONFIG.STORE_NAME);
                const request = store.put(item);

                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(new Error(`Transaction error: ${transaction.error}`));
                request.onerror = () => reject(new Error(`Put error: ${request.error}`));
            });
        } finally {
            db.close();
        }
    }

    /**
     * Retrieves all items from the database
     * @returns {Promise<Array>}
     */
    static async getAllItems() {
        const db = await openDatabase();

        try {
            return await new Promise((resolve, reject) => {
                const transaction = db.transaction(CONFIG.STORE_NAME, 'readonly');
                const store = transaction.objectStore(CONFIG.STORE_NAME);
                const request = store.getAll();

                request.onsuccess = () => resolve(request.result || []);
                request.onerror = () => reject(new Error(`GetAll error: ${request.error}`));
            });
        } finally {
            db.close();
        }
    }

    /**
     * Gets an item by ID
     * @param {string} id - Item ID
     * @returns {Promise<Object|null>}
     */
    static async getItem(id) {
        const db = await openDatabase();

        try {
            return await new Promise((resolve, reject) => {
                const transaction = db.transaction(CONFIG.STORE_NAME, 'readonly');
                const store = transaction.objectStore(CONFIG.STORE_NAME);
                const request = store.get(id);

                request.onsuccess = () => resolve(request.result || null);
                request.onerror = () => reject(new Error(`Get error: ${request.error}`));
            });
        } finally {
            db.close();
        }
    }

    /**
     * Deletes an item by ID
     * @param {string} id - Item ID
     * @returns {Promise<void>}
     */
    static async deleteItem(id) {
        const db = await openDatabase();

        try {
            await new Promise((resolve, reject) => {
                const transaction = db.transaction(CONFIG.STORE_NAME, 'readwrite');
                const store = transaction.objectStore(CONFIG.STORE_NAME);
                const request = store.delete(id);

                transaction.oncomplete = () => resolve();
                transaction.onerror = () => reject(new Error(`Transaction error: ${transaction.error}`));
                request.onerror = () => reject(new Error(`Delete error: ${request.error}`));
            });
        } finally {
            db.close();
        }
    }

    /**
     * Clears all items from the database
     * @returns {Promise<void>}
     */
    static async clearAll() {
        return new Promise((resolve, reject) => {
            const request = indexedDB.deleteDatabase(CONFIG.DB_NAME);
            request.onsuccess = () => resolve();
            request.onerror = () => reject(new Error(`Delete database error: ${request.error}`));
        });
    }

    /**
     * Gets the total count of items
     * @returns {Promise<number>}
     */
    static async getCount() {
        const db = await openDatabase();

        try {
            return await new Promise((resolve, reject) => {
                const transaction = db.transaction(CONFIG.STORE_NAME, 'readonly');
                const store = transaction.objectStore(CONFIG.STORE_NAME);
                const request = store.count();

                request.onsuccess = () => resolve(request.result || 0);
                request.onerror = () => reject(new Error(`Count error: ${request.error}`));
            });
        } finally {
            db.close();
        }
    }
}
