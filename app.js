// Global state
let uploadedData = [];
let forecastResults = null;
let chartInstance = null;
let chartInstanceModal = null; // Modal chart instance
let currentZoomLevel = 1; // Current zoom level for modal chart
let db = null; // IndexedDB database instance
let dbName = 'DemandPlannerDB';
let dbVersion = 1;
let storeName = 'salesData';

// ==================== INDEXEDDB DATABASE ====================

async function initializeDatabase() {
    // Check if IndexedDB is available
    if (!window.indexedDB) {
        console.warn('IndexedDB is not available in this browser');
        return null;
    }
    
    return new Promise((resolve, reject) => {
        try {
            const request = indexedDB.open(dbName, dbVersion);
            
            request.onerror = () => {
                console.error('Database failed to open:', request.error);
                // Don't reject - just resolve with null so app continues
                resolve(null);
            };
            
            request.onsuccess = () => {
                db = request.result;
                console.log('Database opened successfully');
                resolve(db);
            };
            
            request.onupgradeneeded = (event) => {
                const database = event.target.result;
                if (!database.objectStoreNames.contains(storeName)) {
                    const objectStore = database.createObjectStore(storeName, { keyPath: 'id', autoIncrement: true });
                    objectStore.createIndex('sku', 'sku', { unique: false });
                    objectStore.createIndex('date', 'date', { unique: false });
                    objectStore.createIndex('sku_date', ['sku', 'date'], { unique: false });
                    console.log('Database created/upgraded');
                }
            };
        } catch (error) {
            console.error('Error initializing database:', error);
            resolve(null); // Continue without database
        }
    });
}

async function addDataToDatabase(data) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error('Database not initialized'));
            return;
        }
        
        const transaction = db.transaction([storeName], 'readwrite');
        const objectStore = transaction.objectStore(storeName);
        let added = 0;
        let errors = 0;
        
        data.forEach((record, index) => {
            const request = objectStore.add({
                sku: record.sku,
                date: record.date,
                qty: record.qty,
                timestamp: new Date().toISOString()
            });
            
            request.onsuccess = () => {
                added++;
                if (added + errors === data.length) {
                    resolve({ added, errors });
                }
            };
            
            request.onerror = () => {
                errors++;
                if (added + errors === data.length) {
                    resolve({ added, errors });
                }
            };
        });
    });
}

async function queryDatabase(startDate, endDate, skuFilter = null) {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error('Database not initialized'));
            return;
        }
        
        const transaction = db.transaction([storeName], 'readonly');
        const objectStore = transaction.objectStore(storeName);
        const request = objectStore.getAll();
        const results = [];
        
        request.onsuccess = () => {
            const allData = request.result;
            
            allData.forEach(record => {
                const recordDate = new Date(record.date);
                const start = startDate ? new Date(startDate) : null;
                const end = endDate ? new Date(endDate) : null;
                
                // Filter by date range
                if (start && recordDate < start) return;
                if (end && recordDate > end) return;
                
                // Filter by SKU
                if (skuFilter && skuFilter.trim() && !record.sku.toLowerCase().includes(skuFilter.toLowerCase())) {
                    return;
                }
                
                results.push({
                    sku: record.sku,
                    date: record.date,
                    qty: record.qty
                });
            });
            
            resolve(results);
        };
        
        request.onerror = () => {
            reject(request.error);
        };
    });
}

async function getDatabaseStats() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error('Database not initialized'));
            return;
        }
        
        const transaction = db.transaction([storeName], 'readonly');
        const objectStore = transaction.objectStore(storeName);
        const request = objectStore.getAll();
        
        request.onsuccess = () => {
            const allData = request.result;
            const skus = new Set();
            const dates = [];
            
            allData.forEach(record => {
                skus.add(record.sku);
                dates.push(new Date(record.date));
            });
            
            dates.sort((a, b) => a - b);
            const dateRange = dates.length > 0 
                ? `${dates[0].toLocaleDateString()} to ${dates[dates.length - 1].toLocaleDateString()}`
                : '-';
            
            resolve({
                totalRecords: allData.length,
                uniqueSkus: skus.size,
                dateRange: dateRange
            });
        };
        
        request.onerror = () => {
            reject(request.error);
        };
    });
}

async function clearDatabase() {
    return new Promise((resolve, reject) => {
        if (!db) {
            reject(new Error('Database not initialized'));
            return;
        }
        
        const transaction = db.transaction([storeName], 'readwrite');
        const objectStore = transaction.objectStore(storeName);
        const request = objectStore.clear();
        
        request.onsuccess = () => {
            resolve();
        };
        
        request.onerror = () => {
            reject(request.error);
        };
    });
}

async function refreshDatabaseInfo() {
    try {
        const stats = await getDatabaseStats();
        document.getElementById('dbTotalRecords').textContent = stats.totalRecords.toLocaleString();
        document.getElementById('dbDateRange').textContent = stats.dateRange;
        document.getElementById('dbUniqueSkus').textContent = stats.uniqueSkus.toLocaleString();
    } catch (error) {
        console.error('Error refreshing database info:', error);
    }
}

// Initialize
document.addEventListener('DOMContentLoaded', async () => {
    // Initialize event listeners first (critical for file upload)
    initializeEventListeners();
    
    // Then initialize database (non-blocking)
    try {
        await initializeDatabase();
        await refreshDatabaseInfo();
    } catch (error) {
        console.warn('Database initialization failed, but continuing without database features:', error);
        // Continue without database - file upload should still work
    }
});

// ==================== EVENT LISTENERS ====================

function initializeEventListeners() {
    // File upload
    const uploadArea = document.getElementById('uploadArea');
    const fileInput = document.getElementById('fileInput');
    
    if (!uploadArea || !fileInput) {
        console.error('Upload elements not found. Retrying in 100ms...');
        setTimeout(initializeEventListeners, 100);
        return;
    }
    
    console.log('Setting up file upload listeners...');
    
    // Make upload area clearly clickable
    uploadArea.style.cursor = 'pointer';
    
    // Simple click handler - EXACT same pattern as database upload (which works)
    uploadArea.addEventListener('click', () => {
        console.log('Upload area clicked, opening file picker...');
        fileInput.click();
    });
    
    // Verify setup
    console.log('Step 1 Upload area setup complete:', {
        uploadArea: uploadArea ? 'found' : 'missing',
        fileInput: fileInput ? 'found' : 'missing',
        uploadAreaId: uploadArea?.id,
        fileInputId: fileInput?.id
    });
    
    // Drag and drop handlers
    uploadArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        e.stopPropagation();
        uploadArea.style.background = '#f0f2ff';
    });
    
    uploadArea.addEventListener('dragleave', (e) => {
        e.preventDefault();
        e.stopPropagation();
        uploadArea.style.background = '#f8f9ff';
    });
    
    uploadArea.addEventListener('drop', (e) => {
        e.preventDefault();
        e.stopPropagation();
        uploadArea.style.background = '#f8f9ff';
        if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            console.log('File dropped:', e.dataTransfer.files[0].name);
            handleFile(e.dataTransfer.files[0]);
        }
    });
    
    // File input change handler
    fileInput.addEventListener('change', (e) => {
        if (e.target && e.target.files && e.target.files.length > 0) {
            console.log('File selected:', e.target.files[0].name);
            handleFile(e.target.files[0]);
            // Reset input to allow re-uploading the same file
            setTimeout(() => {
                e.target.value = '';
            }, 100);
        }
    });

    // Forecast type selection
    document.querySelectorAll('input[name="forecastType"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            const skuSelector = document.getElementById('skuSelector');
            if (e.target.value === 'sku') {
                skuSelector.style.display = 'block';
            } else {
                skuSelector.style.display = 'none';
            }
        });
    });

    // WMA sliders
    const alphaSlider = document.getElementById('alphaSlider');
    const betaSlider = document.getElementById('betaSlider');
    const wmaCheckbox = document.getElementById('model-wma');

    alphaSlider.addEventListener('input', (e) => {
        const alpha = parseFloat(e.target.value);
        document.getElementById('alphaValue').textContent = alpha.toFixed(2);
        // Auto-adjust beta to maintain sum near 1.0
        const beta = Math.max(0, Math.min(1, 1.0 - alpha));
        betaSlider.value = beta;
        document.getElementById('betaValue').textContent = beta.toFixed(2);
        checkWMAWarning();
    });

    betaSlider.addEventListener('input', (e) => {
        const beta = parseFloat(e.target.value);
        document.getElementById('betaValue').textContent = beta.toFixed(2);
        // Auto-adjust alpha to maintain sum near 1.0
        const alpha = Math.max(0, Math.min(1, 1.0 - beta));
        alphaSlider.value = alpha;
        document.getElementById('alphaValue').textContent = alpha.toFixed(2);
        checkWMAWarning();
    });

    wmaCheckbox.addEventListener('change', (e) => {
        document.getElementById('wmaConfig').style.display = e.target.checked ? 'block' : 'none';
    });

    // Calculate button
    document.getElementById('calculateBtn').addEventListener('click', performForecast);

    // Export buttons
    document.getElementById('exportCSV').addEventListener('click', exportCSV);
    document.getElementById('exportExcel').addEventListener('click', exportExcel);
    
    // Database event listeners
    setupDatabaseListeners();
    
    // Chart modal and export listeners
    setupChartModalListeners();
}

function setupDatabaseListeners() {
    // Database file upload
    const dbUploadArea = document.getElementById('dbUploadArea');
    const dbFileInput = document.getElementById('dbFileInput');
    const importToDbBtn = document.getElementById('importToDbBtn');
    let selectedFiles = [];
    
    dbUploadArea.addEventListener('click', () => dbFileInput.click());
    dbUploadArea.addEventListener('dragover', (e) => {
        e.preventDefault();
        dbUploadArea.style.background = '#f0f2ff';
    });
    dbUploadArea.addEventListener('dragleave', () => {
        dbUploadArea.style.background = '#f8f9ff';
    });
    dbUploadArea.addEventListener('drop', (e) => {
        e.preventDefault();
        dbUploadArea.style.background = '#f8f9ff';
        if (e.dataTransfer.files.length > 0) {
            selectedFiles = Array.from(e.dataTransfer.files);
            importToDbBtn.style.display = 'block';
            importToDbBtn.textContent = `Import ${selectedFiles.length} file(s) to Database`;
        }
    });
    
    dbFileInput.addEventListener('change', (e) => {
        if (e.target.files.length > 0) {
            selectedFiles = Array.from(e.target.files);
            importToDbBtn.style.display = 'block';
            importToDbBtn.textContent = `Import ${selectedFiles.length} file(s) to Database`;
        }
    });
    
    // Import to database
    importToDbBtn.addEventListener('click', async () => {
        if (selectedFiles.length === 0) return;
        
        const statusDiv = document.getElementById('dbImportStatus');
        statusDiv.style.display = 'block';
        statusDiv.innerHTML = '<p>Importing files to database...</p>';
        importToDbBtn.disabled = true;
        
        try {
            let totalAdded = 0;
            let totalErrors = 0;
            
            for (const file of selectedFiles) {
                let data;
                if (file.name.endsWith('.csv')) {
                    data = await parseCSV(file);
                } else {
                    data = await parseExcel(file);
                }
                
                const result = await addDataToDatabase(data);
                totalAdded += result.added;
                totalErrors += result.errors;
            }
            
            statusDiv.innerHTML = `<p style="color: green;">✓ Successfully imported ${totalAdded.toLocaleString()} records from ${selectedFiles.length} file(s).</p>`;
            if (totalErrors > 0) {
                statusDiv.innerHTML += `<p style="color: orange;">⚠ ${totalErrors} records had errors.</p>`;
            }
            
            await refreshDatabaseInfo();
            selectedFiles = [];
            importToDbBtn.style.display = 'none';
            dbFileInput.value = '';
        } catch (error) {
            statusDiv.innerHTML = `<p style="color: red;">✗ Error importing: ${error.message}</p>`;
        } finally {
            importToDbBtn.disabled = false;
        }
    });
    
    // Query database
    document.getElementById('queryDbBtn').addEventListener('click', async () => {
        const startDate = document.getElementById('dbStartDate').value;
        const endDate = document.getElementById('dbEndDate').value;
        const skuFilter = document.getElementById('dbSkuFilter').value;
        const statusDiv = document.getElementById('dbQueryStatus');
        const exportBtn = document.getElementById('exportFromDbBtn');
        
        statusDiv.style.display = 'block';
        statusDiv.innerHTML = '<p>Querying database...</p>';
        exportBtn.style.display = 'none';
        
        try {
            const results = await queryDatabase(startDate, endDate, skuFilter);
            statusDiv.innerHTML = `<p style="color: green;">✓ Found ${results.length.toLocaleString()} records matching criteria.</p>`;
            
            if (results.length > 0) {
                exportBtn.style.display = 'block';
                exportBtn.dataset.queryResults = JSON.stringify(results);
            } else {
                statusDiv.innerHTML += '<p style="color: orange;">No records found. Try adjusting filters.</p>';
            }
        } catch (error) {
            statusDiv.innerHTML = `<p style="color: red;">✗ Error querying: ${error.message}</p>`;
        }
    });
    
    // Export from database to forecasting tool
    document.getElementById('exportFromDbBtn').addEventListener('click', () => {
        const queryResults = document.getElementById('exportFromDbBtn').dataset.queryResults;
        if (!queryResults) return;
        
        try {
            const data = JSON.parse(queryResults);
            uploadedData = data;
            processData(data);
            
            // Show forecast sections
            document.getElementById('forecastTypeSection').style.display = 'block';
            document.getElementById('modelSection').style.display = 'block';
            
            // Scroll to forecast section
            document.getElementById('forecastTypeSection').scrollIntoView({ behavior: 'smooth' });
            
            alert(`✓ ${data.length.toLocaleString()} records loaded from database. You can now proceed with forecasting.`);
        } catch (error) {
            alert(`Error loading data: ${error.message}`);
        }
    });
    
    // Refresh database info
    document.getElementById('refreshDbInfoBtn').addEventListener('click', async () => {
        await refreshDatabaseInfo();
    });
    
    // Clear database
    document.getElementById('clearDbBtn').addEventListener('click', async () => {
        if (confirm('Are you sure you want to clear all data from the database? This cannot be undone.')) {
            try {
                await clearDatabase();
                await refreshDatabaseInfo();
                alert('✓ Database cleared successfully.');
            } catch (error) {
                alert(`Error clearing database: ${error.message}`);
            }
        }
    });
}

function checkWMAWarning() {
    const alpha = parseFloat(document.getElementById('alphaSlider').value);
    const beta = parseFloat(document.getElementById('betaSlider').value);
    const sum = alpha + beta;
    const warning = document.getElementById('wmaWarning');
    if (Math.abs(sum - 1.0) > 0.05) {
        warning.style.display = 'block';
    } else {
        warning.style.display = 'none';
    }
}

// ==================== FILE PARSING ====================

async function handleFile(file) {
    if (!file) {
        console.error('No file provided');
        alert('No file selected. Please try again.');
        return;
    }
    
    console.log('Processing file:', file.name);
    const fileName = file.name;
    const extension = fileName.split('.').pop().toLowerCase();

    if (!['csv', 'xls', 'xlsx'].includes(extension)) {
        alert('Please upload a CSV, XLS, or XLSX file');
        return;
    }

    // Show loading state
    const uploadArea = document.getElementById('uploadArea');
    const originalContent = uploadArea ? uploadArea.innerHTML : null;
    
    if (uploadArea) {
        uploadArea.innerHTML = '<div style="padding: 20px; text-align: center;"><p>Processing: ' + fileName + '</p><p>Please wait...</p></div>';
        uploadArea.style.pointerEvents = 'none';
    }

    try {
        let data;
        if (extension === 'csv') {
            data = await parseCSV(file);
        } else {
            data = await parseExcel(file);
        }

        if (!data || data.length === 0) {
            throw new Error('No data found in file. Please check the file format.');
        }

        uploadedData = data;
        processData(data);
        
        document.getElementById('forecastTypeSection').style.display = 'block';
        document.getElementById('modelSection').style.display = 'block';
        
        console.log('File processed successfully:', data.length, 'records');
        
        // Restore upload area
        if (uploadArea && originalContent) {
            uploadArea.innerHTML = originalContent;
            uploadArea.style.pointerEvents = 'auto';
            // Re-attach click handler
            const fileInput = document.getElementById('fileInput');
            uploadArea.onclick = () => fileInput.click();
        }
    } catch (error) {
        console.error('Error parsing file:', error);
        alert('Error parsing file: ' + error.message + '\n\nPlease check:\n1. File format is correct (CSV, XLS, or XLSX)\n2. File has headers: SKU, Date, Qty_Sold\n3. File is not corrupted');
        
        // Restore upload area
        if (uploadArea && originalContent) {
            uploadArea.innerHTML = originalContent;
            uploadArea.style.pointerEvents = 'auto';
            // Re-attach click handler
            const fileInput = document.getElementById('fileInput');
            uploadArea.onclick = () => fileInput.click();
        }
    }
}

function parseDate(dateStr) {
    // Handle various date formats: M/D/YYYY, MM/DD/YYYY, YYYY-MM-DD, etc.
    if (!dateStr || typeof dateStr !== 'string') return null;
    
    dateStr = dateStr.trim();
    
    // Try parsing M/D/YYYY or MM/DD/YYYY format
    const mdyMatch = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (mdyMatch) {
        const month = parseInt(mdyMatch[1], 10);
        const day = parseInt(mdyMatch[2], 10);
        const year = parseInt(mdyMatch[3], 10);
        const date = new Date(year, month - 1, day);
        // Validate the date
        if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
            return formatDate(date);
        }
    }
    
    // Try parsing YYYY-MM-DD format
    const isoMatch = dateStr.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
    if (isoMatch) {
        const year = parseInt(isoMatch[1], 10);
        const month = parseInt(isoMatch[2], 10);
        const day = parseInt(isoMatch[3], 10);
        const date = new Date(year, month - 1, day);
        if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) {
            return formatDate(date);
        }
    }
    
    // Fallback to native Date parsing
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
        return formatDate(date);
    }
    
    return null;
}

function parseCSV(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const text = e.target.result;
                const lines = text.split('\n').filter(line => line.trim());
                
                // Skip header row
                const data = [];
                let skippedRows = 0;
                for (let i = 1; i < lines.length; i++) {
                    const row = lines[i].split(',').map(cell => cell.trim().replace(/^"|"$/g, ''));
                    if (row.length >= 3) {
                        const sku = row[0];
                        const dateStr = row[1];
                        const qty = parseFloat(row[2]);
                        
                        if (sku && dateStr && !isNaN(qty) && qty >= 0) {
                            const normalizedDate = parseDate(dateStr);
                            if (normalizedDate) {
                                data.push({ sku, date: normalizedDate, qty });
                            } else {
                                skippedRows++;
                                console.warn(`Skipped row ${i + 1}: Invalid date format "${dateStr}"`);
                            }
                        } else {
                            skippedRows++;
                        }
                    }
                }
                
                if (skippedRows > 0) {
                    console.warn(`Skipped ${skippedRows} rows due to invalid data`);
                }
                
                resolve(data);
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = reject;
        reader.readAsText(file);
    });
}

function parseExcel(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (e) => {
            try {
                const data = new Uint8Array(e.target.result);
                const workbook = XLSX.read(data, { type: 'array' });
                const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
                const jsonData = XLSX.utils.sheet_to_json(firstSheet, { header: 1 });
                
                // Skip header row
                const result = [];
                let skippedRows = 0;
                for (let i = 1; i < jsonData.length; i++) {
                    const row = jsonData[i];
                    if (row && row.length >= 3) {
                        const sku = String(row[0] || '').trim();
                        const dateStr = String(row[1] || '').trim();
                        const qty = parseFloat(row[2]);
                        
                        if (sku && dateStr && !isNaN(qty) && qty >= 0) {
                            const normalizedDate = parseDate(dateStr);
                            if (normalizedDate) {
                                result.push({ sku, date: normalizedDate, qty });
                            } else {
                                skippedRows++;
                                console.warn(`Skipped row ${i + 1}: Invalid date format "${dateStr}"`);
                            }
                        } else {
                            skippedRows++;
                        }
                    }
                }
                
                if (skippedRows > 0) {
                    console.warn(`Skipped ${skippedRows} rows due to invalid data`);
                }
                
                resolve(result);
            } catch (error) {
                reject(error);
            }
        };
        reader.onerror = reject;
        reader.readAsArrayBuffer(file);
    });
}

function processData(data) {
    const skus = [...new Set(data.map(d => d.sku))];
    const recordCount = data.length;
    
    document.getElementById('fileName').textContent = 'File loaded';
    document.getElementById('recordCount').textContent = recordCount;
    document.getElementById('skuCount').textContent = skus.length;
    document.getElementById('fileInfo').style.display = 'block';
    
    // Populate SKU datalist
    const skuOptions = document.getElementById('skuOptions');
    skuOptions.innerHTML = '';
    skus.forEach(sku => {
        const option = document.createElement('option');
        option.value = sku;
        option.textContent = sku;
        skuOptions.appendChild(option);
    });
    
    // Clear the input field
    const skuDropdown = document.getElementById('skuDropdown');
    skuDropdown.value = '';
}

// ==================== FORECAST CALCULATION ====================

async function performForecast() {
    const forecastType = document.querySelector('input[name="forecastType"]:checked').value;
    const selectedModels = getSelectedModels();
    const periods = parseInt(document.getElementById('forecastPeriods').value);
    
    if (selectedModels.length === 0) {
        alert('Please select at least one model');
        return;
    }
    
    if (periods < 1 || periods > 24) {
        alert('Forecast periods must be between 1 and 24');
        return;
    }
    
    // Validate SKU if SKU forecast type is selected
    if (forecastType === 'sku') {
        const sku = document.getElementById('skuDropdown').value.trim();
        if (!sku) {
            alert('Please enter or select a SKU');
            document.getElementById('skuDropdown').focus();
            return;
        }
    }
    
    // Show loading
    document.getElementById('loadingSection').style.display = 'block';
    document.getElementById('resultsSection').style.display = 'none';
    
    // Use setTimeout to allow UI to update
    setTimeout(() => {
        try {
            if (forecastType === 'sku') {
                const sku = document.getElementById('skuDropdown').value.trim();
                forecastResults = performSKUForecast(uploadedData, sku, selectedModels, periods);
            } else {
                forecastResults = performBatchForecast(uploadedData, selectedModels, periods);
            }
            
            displayResults(forecastResults);
            document.getElementById('loadingSection').style.display = 'none';
            document.getElementById('resultsSection').style.display = 'block';
        } catch (error) {
            console.error('Forecast error:', error);
            alert('Error calculating forecasts. Please check the console for details.');
            document.getElementById('loadingSection').style.display = 'none';
        }
    }, 100);
}

function getSelectedModels() {
    const models = ['rf', 'gbm', 'nn', 'seasonality', 'wma', 'prophet', 'exponential', 'arima', 'croston'];
    return models.filter(model => document.getElementById(`model-${model}`).checked);
}

function performSKUForecast(data, sku, models, periods) {
    // Filter data for this SKU
    const skuData = data.filter(d => d.sku === sku);
    
    if (skuData.length === 0) {
        throw new Error(`No data found for SKU: ${sku}`);
    }
    
    // Sort by date (ensure dates are properly parsed)
    skuData.sort((a, b) => {
        const dateA = new Date(a.date);
        const dateB = new Date(b.date);
        if (isNaN(dateA.getTime()) || isNaN(dateB.getTime())) {
            console.warn(`Invalid date found for SKU ${sku}:`, a.date, b.date);
        }
        return dateA - dateB;
    });
    
    // Filter out any invalid dates
    const validData = skuData.filter(d => {
        const date = new Date(d.date);
        return !isNaN(date.getTime()) && !isNaN(d.qty) && d.qty >= 0;
    });
    
    if (validData.length === 0) {
        throw new Error(`No valid data found for SKU: ${sku} (all dates or quantities are invalid)`);
    }
    
    if (validData.length < 3) {
        throw new Error(`Insufficient data for SKU: ${sku} (need at least 3 data points, found ${validData.length})`);
    }
    
    const dates = validData.map(d => d.date);
    const values = validData.map(d => d.qty);
    
    // Calculate forecasts for each model
    const modelResults = {};
    
    // Improved validation strategy:
    // - Use 30-40% of data for validation (better coverage of historical periods)
    // - Minimum of 3-6 months for validation depending on dataset size
    // - For datasets < 12 months: use min(6 months, 35% of data) for validation
    // - For datasets >= 12 months: use 30-35% of data for validation
    // - For very small datasets (< 5 months): use minimum 2 months or 40% for validation
    
    let trainSize, validationSize;
    const minValidationMonths = Math.min(6, Math.max(2, Math.floor(values.length * 0.3)));
    
    if (values.length < 5) {
        // Very small dataset: use at least 2 months for validation if possible
        trainSize = Math.max(1, values.length - 2);
        validationSize = values.length - trainSize;
    } else if (values.length < 12) {
        // Small dataset: use 6 months or 35% of data (whichever is larger) for validation
        validationSize = Math.max(minValidationMonths, Math.floor(values.length * 0.35));
        trainSize = values.length - validationSize;
    } else {
        // Larger dataset: use 30-35% of data for validation
        validationSize = Math.max(minValidationMonths, Math.floor(values.length * 0.30));
        trainSize = values.length - validationSize;
    }
    
    // Ensure we have at least 1 data point for training
    trainSize = Math.max(1, trainSize);
    validationSize = values.length - trainSize;
    
    const useValidation = validationSize >= 2 && trainSize >= 1;
    
    const trainValues = values.slice(0, trainSize);
    const validationValues = useValidation ? values.slice(trainSize) : [];
    
    models.forEach(modelName => {
        try {
            let forecast, params, historicalPredictions;
            
            switch(modelName) {
                case 'rf':
                    ({ forecast, params, historicalPredictions } = randomForestForecast(values, periods, trainSize));
                    break;
                case 'gbm':
                    ({ forecast, params, historicalPredictions } = gradientBoostingForecast(values, periods, trainSize));
                    break;
                case 'nn':
                    ({ forecast, params, historicalPredictions } = neuralNetworkForecast(values, periods, trainSize));
                    break;
                case 'seasonality':
                    ({ forecast, params, historicalPredictions } = seasonalityTrendForecast(values, periods, trainSize));
                    break;
                case 'wma':
                    const alpha = parseFloat(document.getElementById('alphaSlider').value);
                    const beta = parseFloat(document.getElementById('betaSlider').value);
                    ({ forecast, params, historicalPredictions } = weightedMovingAverageForecast(values, periods, alpha, beta, trainSize));
                    break;
                case 'prophet':
                    ({ forecast, params, historicalPredictions } = prophetForecast(values, periods, trainSize));
                    break;
                case 'exponential':
                    ({ forecast, params, historicalPredictions } = exponentialSmoothingForecast(values, periods, trainSize));
                    break;
                case 'arima':
                    ({ forecast, params, historicalPredictions } = arimaForecast(values, periods, trainSize));
                    break;
                case 'croston':
                    ({ forecast, params, historicalPredictions } = crostonForecast(values, periods, trainSize));
                    break;
            }
            
            // Calculate errors on validation set
            // Validation Approach:
            // 1. Train model on first N months (training set)
            // 2. Generate predictions for next M months (validation set) - these are "out-of-sample" forecasts
            // 3. Compare validation predictions with actual values to calculate error metrics (MAPE, MAD, etc.)
            // 4. Use the same trained model to forecast future periods
            // 
            // Note: We use 30-35% of historical data for validation (better than 20% for comprehensive testing)
            // This ensures models are tested on sufficient historical periods before forecasting future.
            // The validation set represents periods the model hasn't seen during training, giving realistic error metrics.
            
            let errors;
            let validationActual = [];
            let validationPredicted = [];
            
            if (useValidation && historicalPredictions && historicalPredictions.length >= validationValues.length) {
                // Use validation set predictions (true out-of-sample testing)
                const validationPredictions = historicalPredictions.slice(-validationValues.length);
                validationActual = validationValues;
                validationPredicted = validationPredictions;
                errors = calculateErrors(validationValues, validationPredictions);
            } else {
                // Fallback for very small datasets: use all historical predictions
                // This is less ideal but necessary when we don't have enough data for proper validation
                validationActual = values;
                validationPredicted = historicalPredictions || forecast.slice(0, values.length);
                errors = calculateErrors(validationActual, validationPredicted);
            }
            
            // Calculate confidence intervals based on validation residuals
            const confidenceIntervals = calculateConfidenceIntervals(
                forecast, 
                validationActual, 
                validationPredicted, 
                errors.rmse
            );
            
            modelResults[modelName] = {
                forecast,
                params,
                errors,
                historicalPredictions: historicalPredictions || forecast.slice(0, values.length),
                confidenceIntervals
            };
        } catch (error) {
            console.error(`Error in ${modelName}:`, error);
            const failedForecast = new Array(values.length + periods).fill(0);
            const defaultCI = calculateConfidenceIntervals(failedForecast, values, new Array(values.length).fill(0), 0);
            modelResults[modelName] = {
                forecast: failedForecast,
                params: {},
                errors: { mape: 0, mad: 0, mse: 0, rmse: 0, accuracy: 0 },
                historicalPredictions: new Array(values.length).fill(0),
                confidenceIntervals: defaultCI
            };
        }
    });
    
    // Calculate ensemble (pass actual values for proper error calculation)
    const ensemble = calculateEnsemble(modelResults, periods, values);
    
    // Calculate ensemble confidence intervals
    if (ensemble.forecast && ensemble.forecast.length > 0) {
        // Use ensemble RMSE if available and valid, otherwise let function calculate from residuals
        const ensembleRMSE = (ensemble.errors.rmse > 0 && isFinite(ensemble.errors.rmse)) 
            ? ensemble.errors.rmse 
            : null; // null will trigger auto-calculation in the function
        
        // Use historical portion of ensemble forecast as predictions for comparison
        const historicalEnsemble = ensemble.forecast.slice(0, values.length);
        
        const ensembleCI = calculateConfidenceIntervals(
            ensemble.forecast,
            values,
            historicalEnsemble,
            ensembleRMSE
        );
        ensemble.confidenceIntervals = ensembleCI;
    }
    
    // Generate future dates
    const lastDate = new Date(dates[dates.length - 1]);
    const forecastDates = [];
    for (let i = 1; i <= periods; i++) {
        const nextDate = new Date(lastDate);
        nextDate.setMonth(nextDate.getMonth() + i);
        forecastDates.push(formatDate(nextDate));
    }
    
    return {
        type: 'sku',
        sku,
        historicalData: { dates, values },
        models: modelResults,
        ensemble,
        forecastDates
    };
}

function performBatchForecast(data, models, periods) {
    const skus = [...new Set(data.map(d => d.sku))];
    const results = [];
    const failedSkus = [];
    
    skus.forEach(sku => {
        try {
            const result = performSKUForecast(data, sku, models, periods);
            // Validate that the result has valid forecasts
            if (result && result.ensemble && result.ensemble.forecast && result.ensemble.forecast.length > 0) {
                // Check if forecast has any non-zero values
                const hasValidForecast = result.ensemble.forecast.some(v => v > 0) || 
                                       result.ensemble.validModels.length > 0;
                if (hasValidForecast) {
                    results.push(result);
                } else {
                    failedSkus.push({ sku, reason: 'No valid forecast generated' });
                    console.warn(`SKU ${sku}: No valid forecast generated`);
                }
            } else {
                failedSkus.push({ sku, reason: 'Invalid result structure' });
                console.warn(`SKU ${sku}: Invalid result structure`);
            }
        } catch (error) {
            failedSkus.push({ sku, reason: error.message });
            console.error(`Error processing SKU ${sku}:`, error);
        }
    });
    
    // Log summary
    if (failedSkus.length > 0) {
        console.warn(`Batch forecast completed: ${results.length} successful, ${failedSkus.length} failed`);
        console.warn('Failed SKUs:', failedSkus);
    }
    
    return {
        type: 'batch',
        results,
        failedSkus: failedSkus.length > 0 ? failedSkus : undefined
    };
}

// ==================== FORECASTING MODELS ====================

function randomForestForecast(values, periods, trainSize = values.length) {
    const numTrees = 5;
    const maxDepth = 3;
    
    const trainValues = values.slice(0, trainSize);
    
    // Create features: lag1, lag2, trend, moving_avg
    const features = [];
    const targets = [];
    
    for (let i = 2; i < trainValues.length; i++) {
        features.push([
            trainValues[i - 1] || 0,
            trainValues[i - 2] || 0,
            i,
            (trainValues[i - 1] + trainValues[i - 2]) / 2
        ]);
        targets.push(trainValues[i]);
    }
    
    if (features.length === 0) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { numTrees, maxDepth } 
        };
    }
    
    // Train trees (simplified)
    const trees = [];
    for (let t = 0; t < numTrees; t++) {
        trees.push(trainTree(features, targets, maxDepth));
    }
    
    // Generate historical predictions (for validation)
    const historicalPredictions = [...trainValues];
    for (let i = trainSize; i < values.length; i++) {
        const feature = [
            historicalPredictions[historicalPredictions.length - 1] || 0,
            historicalPredictions[historicalPredictions.length - 2] || 0,
            i,
            (historicalPredictions[historicalPredictions.length - 1] + (historicalPredictions[historicalPredictions.length - 2] || historicalPredictions[historicalPredictions.length - 1])) / 2
        ];
        const predictions = trees.map(tree => predictTree(tree, feature));
        const avgPred = predictions.reduce((a, b) => a + b, 0) / predictions.length;
        historicalPredictions.push(Math.max(0, avgPred));
    }
    
    // Forecast future periods
    const futureForecast = [];
    let lastIdx = historicalPredictions.length - 1;
    
    for (let p = 0; p < periods; p++) {
        const feature = [
            historicalPredictions[lastIdx] || 0,
            historicalPredictions[lastIdx - 1] || 0,
            lastIdx + p + 1,
            (historicalPredictions[lastIdx] + (historicalPredictions[lastIdx - 1] || historicalPredictions[lastIdx])) / 2
        ];
        
        const predictions = trees.map(tree => predictTree(tree, feature));
        const avgPred = predictions.reduce((a, b) => a + b, 0) / predictions.length;
        futureForecast.push(Math.max(0, avgPred));
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { numTrees, maxDepth } 
    };
}

function trainTree(features, targets, maxDepth) {
    // Simplified decision tree (mean-based split)
    if (maxDepth === 0 || features.length <= 1) {
        return { type: 'leaf', value: targets.reduce((a, b) => a + b, 0) / targets.length };
    }
    
    const mean = targets.reduce((a, b) => a + b, 0) / targets.length;
    const splitIdx = Math.floor(features.length / 2);
    const splitValue = features[splitIdx][0];
    
    const leftFeatures = [];
    const leftTargets = [];
    const rightFeatures = [];
    const rightTargets = [];
    
    features.forEach((f, i) => {
        if (f[0] <= splitValue) {
            leftFeatures.push(f);
            leftTargets.push(targets[i]);
        } else {
            rightFeatures.push(f);
            rightTargets.push(targets[i]);
        }
    });
    
    return {
        type: 'node',
        splitValue,
        left: trainTree(leftFeatures, leftTargets, maxDepth - 1),
        right: trainTree(rightFeatures, rightTargets, maxDepth - 1)
    };
}

function predictTree(tree, feature) {
    if (tree.type === 'leaf') {
        return tree.value;
    }
    if (feature[0] <= tree.splitValue) {
        return predictTree(tree.left, feature);
    } else {
        return predictTree(tree.right, feature);
    }
}

function gradientBoostingForecast(values, periods, trainSize = values.length) {
    const iterations = 10;
    const learningRate = 0.1;
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length < 2) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { iterations, learningRate } 
        };
    }
    
    // Initial prediction (mean)
    const mean = trainValues.reduce((a, b) => a + b, 0) / trainValues.length;
    let predictions = new Array(trainValues.length).fill(mean);
    
    // Gradient boosting iterations
    for (let iter = 0; iter < iterations; iter++) {
        const residuals = trainValues.map((v, i) => v - predictions[i]);
        
        // Simple tree to predict residuals (using moving average)
        const residualPredictions = [];
        for (let i = 0; i < trainValues.length; i++) {
            if (i === 0) {
                residualPredictions.push(0);
            } else {
                residualPredictions.push(residuals[i - 1] * 0.5);
            }
        }
        
        // Update predictions
        predictions = predictions.map((p, i) => p + learningRate * residualPredictions[i]);
    }
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    let trend = (trainValues[trainValues.length - 1] - trainValues[0]) / trainValues.length;
    
    for (let i = trainSize; i < values.length; i++) {
        const lastPred = predictions[predictions.length - 1];
        const nextPred = lastPred + trend * learningRate;
        historicalPredictions.push(Math.max(0, nextPred));
        predictions.push(nextPred);
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        const lastPred = predictions[predictions.length - 1];
        const nextPred = lastPred + trend * learningRate;
        futureForecast.push(Math.max(0, nextPred));
        predictions.push(nextPred);
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { iterations, learningRate } 
    };
}

function neuralNetworkForecast(values, periods, trainSize = values.length) {
    const hiddenSize = 4;
    const epochs = 50;
    const learningRate = 0.01;
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length < 4) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { hiddenSize, epochs } 
        };
    }
    
    // Normalize data based on training set
    const maxVal = Math.max(...trainValues);
    const minVal = Math.min(...trainValues);
    const range = maxVal - minVal || 1;
    const normalizedTrain = trainValues.map(v => (v - minVal) / range);
    
    // Simple neural network (3 inputs -> 4 hidden -> 1 output)
    let weights1 = Array(3).fill(0).map(() => Array(hiddenSize).fill(0).map(() => Math.random() * 0.1 - 0.05));
    let weights2 = Array(hiddenSize).fill(0).map(() => Math.random() * 0.1 - 0.05);
    let bias1 = Array(hiddenSize).fill(0);
    let bias2 = 0;
    
    // Training on training set only
    for (let epoch = 0; epoch < epochs; epoch++) {
        for (let i = 3; i < normalizedTrain.length; i++) {
            const input = [normalizedTrain[i - 3], normalizedTrain[i - 2], normalizedTrain[i - 1]];
            const target = normalizedTrain[i];
            
            // Forward pass
            const hidden = weights1[0].map((_, j) => {
                const sum = input.reduce((acc, val, k) => acc + val * weights1[k][j], 0) + bias1[j];
                return sigmoid(sum);
            });
            
            const output = hidden.reduce((acc, val, j) => acc + val * weights2[j], 0) + bias2;
            const error = target - output;
            
            // Backward pass (simplified)
            const outputGrad = error;
            const hiddenGrad = weights2.map(w => outputGrad * w);
            
            // Update weights (simplified)
            weights2 = weights2.map((w, j) => w + learningRate * outputGrad * hidden[j]);
            bias2 += learningRate * outputGrad;
            
            for (let k = 0; k < 3; k++) {
                for (let j = 0; j < hiddenSize; j++) {
                    weights1[k][j] += learningRate * hiddenGrad[j] * input[k];
                }
            }
        }
    }
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    let lastInput = [
        normalizedTrain[normalizedTrain.length - 3] || 0,
        normalizedTrain[normalizedTrain.length - 2] || 0,
        normalizedTrain[normalizedTrain.length - 1] || 0
    ];
    
    for (let i = trainSize; i < values.length; i++) {
        const hidden = weights1[0].map((_, j) => {
            const sum = lastInput.reduce((acc, val, k) => acc + val * weights1[k][j], 0) + bias1[j];
            return sigmoid(sum);
        });
        
        const output = hidden.reduce((acc, val, j) => acc + val * weights2[j], 0) + bias2;
        const denormalized = output * range + minVal;
        historicalPredictions.push(Math.max(0, denormalized));
        lastInput = [lastInput[1], lastInput[2], output];
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        const hidden = weights1[0].map((_, j) => {
            const sum = lastInput.reduce((acc, val, k) => acc + val * weights1[k][j], 0) + bias1[j];
            return sigmoid(sum);
        });
        
        const output = hidden.reduce((acc, val, j) => acc + val * weights2[j], 0) + bias2;
        const denormalized = output * range + minVal;
        futureForecast.push(Math.max(0, denormalized));
        lastInput = [lastInput[1], lastInput[2], output];
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { hiddenSize, epochs } 
    };
}

function sigmoid(x) {
    return 1 / (1 + Math.exp(-Math.max(-500, Math.min(500, x))));
}

function seasonalityTrendForecast(values, periods, trainSize = values.length) {
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length < 12) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { seasonalPeriod: 12 } 
        };
    }
    
    // Calculate trend based on training data
    const n = trainValues.length;
    const trend = (trainValues[n - 1] - trainValues[0]) / n;
    const baseTrend = trainValues[0];
    
    // Calculate seasonal indices (12-month cycle) from training data
    const seasonalIndices = Array(12).fill(1);
    const monthlyValues = Array(12).fill(0).map(() => []);
    
    trainValues.forEach((v, i) => {
        const monthIdx = i % 12;
        monthlyValues[monthIdx].push(v);
    });
    
    const overallMean = trainValues.reduce((a, b) => a + b, 0) / trainValues.length;
    
    for (let m = 0; m < 12; m++) {
        if (monthlyValues[m].length > 0) {
            const monthMean = monthlyValues[m].reduce((a, b) => a + b, 0) / monthlyValues[m].length;
            seasonalIndices[m] = monthMean / overallMean;
        }
    }
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    
    for (let i = trainSize; i < values.length; i++) {
        const monthIdx = i % 12;
        const trendValue = baseTrend + trend * i;
        const seasonalValue = seasonalIndices[monthIdx];
        const forecast = Math.max(0, trendValue * seasonalValue);
        historicalPredictions.push(forecast);
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        const futureIdx = values.length + p;
        const futureMonth = futureIdx % 12;
        const trendValue = baseTrend + trend * futureIdx;
        const seasonalValue = seasonalIndices[futureMonth];
        const forecast = Math.max(0, trendValue * seasonalValue);
        futureForecast.push(forecast);
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { seasonalPeriod: 12 } 
    };
}

function weightedMovingAverageForecast(values, periods, alpha, beta, trainSize = values.length) {
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length < 2) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { alpha: 1.0, beta: 0.0 } 
        };
    }
    
    // Formula: Forecast(t) = (t-1) × α + (t-2) × β
    // Normalize alpha and beta if they don't sum to 1 (optional, but recommended)
    const sum = alpha + beta;
    const normalizedAlpha = sum > 0 ? alpha / sum : 0.7;
    const normalizedBeta = sum > 0 ? beta / sum : 0.3;
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    
    for (let i = trainSize; i < values.length; i++) {
        const lastIdx = historicalPredictions.length - 1;
        const prev1 = historicalPredictions[lastIdx] || 0;      // (t-1)
        const prev2 = historicalPredictions[lastIdx - 1] || prev1; // (t-2)
        
        // Forecast(t) = (t-1) × α + (t-2) × β
        const forecast = normalizedAlpha * prev1 + normalizedBeta * prev2;
        historicalPredictions.push(Math.max(0, forecast));
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        const lastIdx = historicalPredictions.length - 1;
        const prev1 = historicalPredictions[lastIdx] || 0;      // (t-1)
        const prev2 = historicalPredictions[lastIdx - 1] || prev1; // (t-2)
        
        // Forecast(t) = (t-1) × α + (t-2) × β
        const forecast = normalizedAlpha * prev1 + normalizedBeta * prev2;
        futureForecast.push(Math.max(0, forecast));
        historicalPredictions.push(forecast);
    }
    
    return { 
        forecast: [...historicalPredictions.slice(0, values.length), ...futureForecast], 
        historicalPredictions: historicalPredictions.slice(0, values.length),
        params: { alpha: normalizedAlpha, beta: normalizedBeta } 
    };
}

function prophetForecast(values, periods, trainSize = values.length) {
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length < 12) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: {} 
        };
    }
    
    // Calculate linear trend based on training data
    const n = trainValues.length;
    const x = Array(n).fill(0).map((_, i) => i);
    const y = trainValues;
    
    const xMean = x.reduce((a, b) => a + b, 0) / n;
    const yMean = y.reduce((a, b) => a + b, 0) / n;
    
    let numerator = 0;
    let denominator = 0;
    
    for (let i = 0; i < n; i++) {
        numerator += (x[i] - xMean) * (y[i] - yMean);
        denominator += Math.pow(x[i] - xMean, 2);
    }
    
    const slope = denominator !== 0 ? numerator / denominator : 0;
    const intercept = yMean - slope * xMean;
    
    // Extract seasonal component from training data
    const seasonalIndices = Array(12).fill(1);
    const monthlyValues = Array(12).fill(0).map(() => []);
    
    trainValues.forEach((v, i) => {
        const monthIdx = i % 12;
        monthlyValues[monthIdx].push(v);
    });
    
    const overallMean = trainValues.reduce((a, b) => a + b, 0) / trainValues.length;
    
    for (let m = 0; m < 12; m++) {
        if (monthlyValues[m].length > 0) {
            const monthMean = monthlyValues[m].reduce((a, b) => a + b, 0) / monthlyValues[m].length;
            seasonalIndices[m] = monthMean / overallMean;
        }
    }
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    
    for (let i = trainSize; i < values.length; i++) {
        const trend = intercept + slope * i;
        const seasonal = seasonalIndices[i % 12];
        const forecast = Math.max(0, trend * seasonal);
        historicalPredictions.push(forecast);
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        const futureIdx = values.length + p;
        const trend = intercept + slope * futureIdx;
        const seasonal = seasonalIndices[futureIdx % 12];
        const forecast = Math.max(0, trend * seasonal);
        futureForecast.push(forecast);
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { slope, intercept } 
    };
}

function exponentialSmoothingForecast(values, periods, trainSize = values.length) {
    const alpha = 0.3;
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length === 0) {
        const historicalPredictions = new Array(values.length).fill(0);
        const futureForecast = new Array(periods).fill(0);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { alpha } 
        };
    }
    
    // Calculate smoothed values on training data
    const smoothed = [trainValues[0]];
    
    for (let i = 1; i < trainValues.length; i++) {
        const smoothedValue = alpha * trainValues[i] + (1 - alpha) * smoothed[i - 1];
        smoothed.push(smoothedValue);
    }
    
    // Generate historical predictions for validation
    const lastSmoothed = smoothed[smoothed.length - 1];
    const historicalPredictions = [...trainValues];
    
    for (let i = trainSize; i < values.length; i++) {
        historicalPredictions.push(Math.max(0, lastSmoothed));
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        futureForecast.push(Math.max(0, lastSmoothed));
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { alpha } 
    };
}

function arimaForecast(values, periods, trainSize = values.length) {
    const trainValues = values.slice(0, trainSize);
    
    if (trainValues.length < 2) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: {} 
        };
    }
    
    // Calculate first differences from training data
    const differences = [];
    for (let i = 1; i < trainValues.length; i++) {
        differences.push(trainValues[i] - trainValues[i - 1]);
    }
    
    // Moving average of differences
    const window = Math.min(3, differences.length);
    const avgDiff = differences.slice(-window).reduce((a, b) => a + b, 0) / window;
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    let lastValue = trainValues[trainValues.length - 1];
    
    for (let i = trainSize; i < values.length; i++) {
        lastValue = lastValue + avgDiff;
        historicalPredictions.push(Math.max(0, lastValue));
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        lastValue = lastValue + avgDiff;
        futureForecast.push(Math.max(0, lastValue));
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { avgDiff } 
    };
}

function crostonForecast(values, periods, trainSize = values.length) {
    const trainValues = values.slice(0, trainSize);
    const alpha = 0.1; // Smoothing parameter for Croston's method
    
    if (trainValues.length < 2) {
        const lastValue = trainValues[trainValues.length - 1] || 0;
        const historicalPredictions = values.map((v, i) => i < trainSize ? v : lastValue);
        const futureForecast = new Array(periods).fill(lastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { alpha } 
        };
    }
    
    // Croston's Method: Separates demand into two components
    // 1. Demand sizes (non-zero values)
    // 2. Intervals between demands (periods between non-zero values)
    
    // Extract demand sizes and intervals from training data
    const demandSizes = [];
    const intervals = [];
    let lastNonZeroIndex = -1;
    let intervalCount = 0;
    
    for (let i = 0; i < trainValues.length; i++) {
        if (trainValues[i] > 0) {
            // Record demand size
            demandSizes.push(trainValues[i]);
            
            // Record interval since last demand
            if (lastNonZeroIndex >= 0) {
                intervals.push(i - lastNonZeroIndex);
            } else if (demandSizes.length === 1) {
                // First demand, assume interval of 1
                intervals.push(1);
            }
            
            lastNonZeroIndex = i;
            intervalCount = 0;
        } else {
            intervalCount++;
        }
    }
    
    // If no non-zero values found, return zero forecast
    if (demandSizes.length === 0) {
        const historicalPredictions = new Array(values.length).fill(0);
        const futureForecast = new Array(periods).fill(0);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { alpha, demandSizes: 0, avgInterval: 0 } 
        };
    }
    
    // If only one non-zero value, use it as forecast
    if (demandSizes.length === 1) {
        const avgDemand = demandSizes[0];
        const avgInterval = Math.max(1, intervals.length > 0 ? intervals[0] : trainValues.length);
        const forecastValue = avgDemand / avgInterval;
        
        const historicalPredictions = values.map((v, i) => {
            if (i < trainSize) return v;
            return forecastValue;
        });
        const futureForecast = new Array(periods).fill(forecastValue);
        return { 
            forecast: [...historicalPredictions, ...futureForecast], 
            historicalPredictions,
            params: { alpha, avgDemand, avgInterval } 
        };
    }
    
    // Apply exponential smoothing to demand sizes
    let smoothedDemand = demandSizes[0];
    for (let i = 1; i < demandSizes.length; i++) {
        smoothedDemand = alpha * demandSizes[i] + (1 - alpha) * smoothedDemand;
    }
    
    // Apply exponential smoothing to intervals
    let smoothedInterval = intervals.length > 0 ? intervals[0] : 1;
    for (let i = 1; i < intervals.length; i++) {
        smoothedInterval = alpha * intervals[i] + (1 - alpha) * smoothedInterval;
    }
    
    // Ensure minimum interval of 1
    smoothedInterval = Math.max(1, smoothedInterval);
    
    // Croston's forecast: demand size / interval
    const crostonForecastValue = smoothedDemand / smoothedInterval;
    
    // Generate historical predictions for validation
    const historicalPredictions = [...trainValues];
    
    // For validation period, use Croston's forecast
    for (let i = trainSize; i < values.length; i++) {
        historicalPredictions.push(Math.max(0, crostonForecastValue));
    }
    
    // Forecast future periods
    const futureForecast = [];
    for (let p = 0; p < periods; p++) {
        futureForecast.push(Math.max(0, crostonForecastValue));
    }
    
    return { 
        forecast: [...historicalPredictions, ...futureForecast], 
        historicalPredictions,
        params: { alpha, smoothedDemand, smoothedInterval, forecastValue: crostonForecastValue } 
    };
}

// ==================== ENSEMBLE CALCULATION ====================

function calculateEnsemble(modelResults, periods, actualValues) {
    const validModels = [];
    const modelNames = Object.keys(modelResults);
    
    // Validate models
    modelNames.forEach(modelName => {
        const result = modelResults[modelName];
        const mape = result.errors.mape;
        const forecast = result.forecast;
        const historicalPredictions = result.historicalPredictions || forecast.slice(0, actualValues.length);
        
        // Check if model is valid
        // Check std dev on historical predictions (validation set) instead of future forecasts
        // This is more meaningful since we actually evaluated the model on this data
        const historicalStdDev = calculateStdDev(historicalPredictions);
        const futureStdDev = calculateStdDev(forecast.slice(-periods));
        
        // Model is valid if:
        // 1. MAPE is reasonable (between 0.5% and 2000% - increased for volatile/intermittent demand)
        // 2. Has variation in historical predictions (std dev > 0.01) OR has variation in future forecasts
        //    (This allows models with constant future forecasts but good historical performance)
        // 3. No invalid values (NaN, Infinity)
        // 4. For very high MAPE (>1000%), also check if MAD is reasonable relative to data scale
        const hasVariation = historicalStdDev > 0.01 || futureStdDev > 0.01;
        const avgActual = actualValues.length > 0 ? actualValues.reduce((a, b) => a + b, 0) / actualValues.length : 0;
        const madRatio = avgActual > 0 ? result.errors.mad / avgActual : 1;
        
        // More flexible validation: allow higher MAPE if MAD is reasonable
        const mapeThreshold = madRatio < 2.0 ? 2000 : 1000; // If MAD is less than 2x average, allow up to 2000% MAPE
        const isValid = mape > 0.5 && mape < mapeThreshold && hasVariation && 
                       !forecast.some(v => isNaN(v) || !isFinite(v));
        
        if (isValid) {
            validModels.push({
                name: modelName,
                forecast: forecast,
                mape: mape
            });
        }
    });
    
    if (validModels.length === 0) {
        const defaultLength = modelResults[Object.keys(modelResults)[0]]?.forecast.length || actualValues.length + periods;
        return {
            forecast: new Array(defaultLength).fill(0),
            weights: {},
            validModels: [],
            errors: { mape: 0, mad: 0, mse: 0, rmse: 0, accuracy: 0 }
        };
    }
    
    // Calculate inverse MAPE weights
    const inverseMAPEs = validModels.map(m => 1 / m.mape);
    const sumInverseMAPE = inverseMAPEs.reduce((a, b) => a + b, 0);
    const weights = {};
    
    validModels.forEach((model, idx) => {
        weights[model.name] = inverseMAPEs[idx] / sumInverseMAPE;
    });
    
    // Calculate weighted ensemble forecast
    const forecastLength = validModels[0].forecast.length;
    const ensembleForecast = [];
    
    for (let i = 0; i < forecastLength; i++) {
        let weightedSum = 0;
        validModels.forEach(model => {
            weightedSum += weights[model.name] * model.forecast[i];
        });
        ensembleForecast.push(Math.max(0, weightedSum));
    }
    
    // Calculate ensemble errors using actual values and historical predictions
    const historicalLength = actualValues.length;
    const historicalActual = actualValues;
    const historicalEnsemble = ensembleForecast.slice(0, historicalLength);
    const ensembleErrors = calculateErrors(historicalActual, historicalEnsemble);
    
    return {
        forecast: ensembleForecast,
        weights,
        validModels: validModels.map(m => m.name),
        errors: ensembleErrors
    };
}

function calculateStdDev(values) {
    if (values.length === 0) return 0;
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / values.length;
    return Math.sqrt(variance);
}

// ==================== ERROR METRICS ====================

function calculateErrors(actual, predicted) {
    if (actual.length === 0 || predicted.length === 0) {
        return { mape: 0, mad: 0, mse: 0, rmse: 0, accuracy: 0 };
    }
    
    const minLength = Math.min(actual.length, predicted.length);
    let sumAbsError = 0;
    let sumSquaredError = 0;
    let sumPercentError = 0;
    let validCount = 0;
    
    // Use symmetric MAPE (sMAPE) for better handling of small values
    // sMAPE = mean(|actual - predicted| / ((actual + predicted) / 2)) * 100
    let sumSymmetricPercentError = 0;
    
    for (let i = 0; i < minLength; i++) {
        if (actual[i] !== null && actual[i] !== undefined && 
            predicted[i] !== null && predicted[i] !== undefined &&
            !isNaN(actual[i]) && !isNaN(predicted[i])) {
            const error = actual[i] - predicted[i];
            sumAbsError += Math.abs(error);
            sumSquaredError += error * error;
            
            // Standard MAPE (only for non-zero actuals)
            if (actual[i] > 0) {
                sumPercentError += Math.abs(error / actual[i]);
                validCount++;
            }
            
            // Symmetric MAPE (handles zero values better)
            const denominator = (Math.abs(actual[i]) + Math.abs(predicted[i])) / 2;
            if (denominator > 0.01) { // Avoid division by very small numbers
                sumSymmetricPercentError += Math.abs(error / denominator);
            }
        }
    }
    
    if (validCount === 0) {
        // Fallback to symmetric MAPE if no non-zero actuals
        const symmetricMape = minLength > 0 ? (sumSymmetricPercentError / minLength) * 100 : 0;
        const mad = sumAbsError / minLength;
        const mse = sumSquaredError / minLength;
        const rmse = Math.sqrt(mse);
        const accuracy = Math.max(0, 100 - Math.min(symmetricMape, 2000)); // Cap at 2000%
        return { mape: symmetricMape, mad, mse, rmse, accuracy };
    }
    
    // Use standard MAPE but cap extreme values to prevent inflation from small actuals
    let mape = (sumPercentError / validCount) * 100;
    
    // Cap MAPE at 2000% to prevent extreme inflation from very small actual values
    // This happens when actual is near zero but prediction is reasonable
    mape = Math.min(mape, 2000);
    
    const mad = sumAbsError / minLength;
    const mse = sumSquaredError / minLength;
    const rmse = Math.sqrt(mse);
    const accuracy = Math.max(0, 100 - mape);
    
    return { mape, mad, mse, rmse, accuracy };
}

// ==================== CONFIDENCE INTERVALS ====================

function calculateConfidenceIntervals(forecast, actual, predicted, rmse, confidenceLevel = 0.95) {
    // Calculate confidence intervals using RMSE as standard error estimate
    // For 95% confidence: z-score = 1.96, for 90%: 1.645, for 80%: 1.28
    
    const zScores = {
        0.80: 1.28,
        0.90: 1.645,
        0.95: 1.96,
        0.99: 2.576
    };
    
    const zScore = zScores[confidenceLevel] || 1.96;
    
    // Handle invalid or zero RMSE
    // If RMSE is 0, NaN, undefined, or very small, calculate it from residuals
    let validRMSE = rmse;
    
    if (!validRMSE || validRMSE === 0 || isNaN(validRMSE) || !isFinite(validRMSE)) {
        // Calculate RMSE from actual vs predicted residuals
        if (actual && predicted && actual.length > 0 && predicted.length > 0) {
            const minLength = Math.min(actual.length, predicted.length);
            let sumSquaredError = 0;
            let validCount = 0;
            
            for (let i = 0; i < minLength; i++) {
                if (actual[i] !== null && actual[i] !== undefined && 
                    predicted[i] !== null && predicted[i] !== undefined &&
                    !isNaN(actual[i]) && !isNaN(predicted[i])) {
                    const error = actual[i] - predicted[i];
                    sumSquaredError += error * error;
                    validCount++;
                }
            }
            
            if (validCount > 0) {
                validRMSE = Math.sqrt(sumSquaredError / validCount);
            } else {
                // Fallback: use standard deviation of forecast values
                const forecastValues = forecast.filter(v => v !== null && v !== undefined && !isNaN(v) && v > 0);
                if (forecastValues.length > 0) {
                    const mean = forecastValues.reduce((a, b) => a + b, 0) / forecastValues.length;
                    const variance = forecastValues.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / forecastValues.length;
                    validRMSE = Math.sqrt(variance) || mean * 0.1 || 1.0; // At least 10% of mean or 1.0
                } else {
                    validRMSE = 1.0; // Absolute minimum fallback
                }
            }
        } else {
            // Use percentage of forecast mean as fallback
            const forecastValues = forecast.filter(v => v !== null && v !== undefined && !isNaN(v) && v > 0);
            if (forecastValues.length > 0) {
                const mean = forecastValues.reduce((a, b) => a + b, 0) / forecastValues.length;
                validRMSE = mean * 0.15 || 1.0; // 15% of mean as default uncertainty
            } else {
                validRMSE = 1.0;
            }
        }
    }
    
    // Ensure RMSE is not too small (minimum 1% of average forecast value)
    const forecastValues = forecast.filter(v => v !== null && v !== undefined && !isNaN(v) && v > 0);
    if (forecastValues.length > 0) {
        const avgForecast = forecastValues.reduce((a, b) => a + b, 0) / forecastValues.length;
        const minRMSE = avgForecast * 0.05; // Minimum 5% of average
        validRMSE = Math.max(validRMSE, minRMSE);
    }
    
    // Use RMSE as estimate of forecast standard error
    // Confidence interval widens for future periods (uncertainty increases with horizon)
    const lower = [];
    const upper = [];
    
    for (let i = 0; i < forecast.length; i++) {
        const forecastValue = forecast[i] || 0;
        
        // For historical periods: use RMSE directly
        // For future periods: increase uncertainty (multiply by sqrt of horizon)
        const isFuture = i >= (actual ? actual.length : forecast.length);
        const horizon = isFuture ? (i - (actual ? actual.length : 0) + 1) : 1;
        const stdError = validRMSE * Math.sqrt(Math.max(1, horizon));
        
        const margin = zScore * stdError;
        
        // Calculate bounds - ensure lower bound is meaningful (at least 10% below forecast if forecast > 0)
        let lowerBound = forecastValue - margin;
        
        // If forecast is positive, ensure lower bound is at least 10% below forecast
        // This prevents zero lower bounds when margin is large relative to forecast
        if (forecastValue > 0 && lowerBound <= 0) {
            lowerBound = forecastValue * 0.1; // At least 10% of forecast
        }
        
        // Ensure lower bound is non-negative
        lowerBound = Math.max(0, lowerBound);
        
        const upperBound = forecastValue + margin;
        
        lower.push(lowerBound);
        upper.push(upperBound);
    }
    
    return {
        lower,
        upper,
        confidenceLevel
    };
}

// ==================== RESULTS DISPLAY ====================

function displayResults(results) {
    if (results.type === 'batch') {
        displayBatchResults(results);
    } else {
        displaySKUResults(results);
    }
}

function displaySKUResults(results) {
    // Show chart container
    document.querySelector('.chart-container').style.display = 'block';
    
    // Display ensemble card
    const ensembleCard = document.getElementById('ensembleCard');
    const modelCardsContainer = document.getElementById('modelCards');
    
    // Clear any previous warnings
    const existingWarning = modelCardsContainer.querySelector('.validation-warning');
    if (existingWarning) {
        existingWarning.remove();
    }
    
    if (results.ensemble.validModels.length > 0) {
        const ensembleErrors = results.ensemble.errors;
        ensembleCard.style.display = 'block';
        document.getElementById('ensembleMAPE').textContent = ensembleErrors.mape.toFixed(2) + '%';
        document.getElementById('ensembleMAPE').className = 'metric-value ' + getMAPEClass(ensembleErrors.mape);
        document.getElementById('ensembleAccuracy').textContent = ensembleErrors.accuracy.toFixed(2) + '%';
        document.getElementById('ensembleModelsCount').textContent = results.ensemble.validModels.length;
    } else {
        ensembleCard.style.display = 'none';
        // Show warning if no models are valid
        const warning = document.createElement('div');
        warning.className = 'validation-warning';
        warning.style.cssText = 'padding: 15px; background: #fff3cd; border: 2px solid #ffc107; border-radius: 8px; margin-bottom: 20px; color: #856404; font-size: 0.9em;';
        warning.innerHTML = '<strong>⚠️ Warning:</strong> All models were excluded due to high error rates. This may indicate:<br>' +
                          '• Very volatile or intermittent demand patterns<br>' +
                          '• Insufficient historical data<br>' +
                          '• Data quality issues<br><br>' +
                          '<strong>Training Parameters Used:</strong><br>' +
                          '• Training/Validation Split: 65-70% training, 30-35% validation<br>' +
                          '• Random Forest: 5 trees, max depth 3<br>' +
                          '• Features: Lag1, Lag2, Trend, Moving Average<br><br>' +
                          'Consider: Using more historical data, checking data quality, or manually reviewing individual model forecasts.';
        modelCardsContainer.insertBefore(warning, modelCardsContainer.firstChild);
    }
    
    // Display model cards
    modelCardsContainer.innerHTML = '';
    
    const modelNames = {
        rf: 'Random Forest',
        gbm: 'Gradient Boosting',
        nn: 'Neural Network',
        seasonality: 'Seasonality & Trend',
        wma: 'Weighted Moving Average',
        prophet: 'Prophet',
        exponential: 'Exponential Smoothing',
        arima: 'ARIMA/SARIMA',
        croston: "Croston's Method"
    };
    
    Object.keys(results.models).forEach(modelName => {
        const modelResult = results.models[modelName];
        const isExcluded = !results.ensemble.validModels.includes(modelName);
        const card = createModelCard(modelNames[modelName], modelResult.errors, 
                                     results.ensemble.weights[modelName], isExcluded);
        modelCardsContainer.appendChild(card);
    });
    
    // Display comparison table
    displayComparisonTable(results);
    
    // Display chart
    displayChart(results);
}

function createModelCard(modelName, errors, weight, isExcluded) {
    const card = document.createElement('div');
    card.className = 'model-card' + (isExcluded ? ' excluded' : '');
    
    const mapeClass = getMAPEClass(errors.mape);
    
    card.innerHTML = `
        <h3>${modelName}${isExcluded ? ' (EXCLUDED)' : ''}</h3>
        <div class="metrics-grid">
            <div class="metric-card">
                <span class="metric-label">MAPE</span>
                <span class="metric-value ${mapeClass}">${errors.mape.toFixed(2)}%</span>
            </div>
            <div class="metric-card">
                <span class="metric-label">Accuracy</span>
                <span class="metric-value">${errors.accuracy.toFixed(2)}%</span>
            </div>
            ${!isExcluded && weight ? `
            <div class="metric-card">
                <span class="metric-label">Weight</span>
                <span class="metric-value">${(weight * 100).toFixed(1)}%</span>
            </div>
            ` : ''}
        </div>
    `;
    
    return card;
}

function getMAPEClass(mape) {
    if (mape < 10) return 'excellent';
    if (mape < 20) return 'good';
    if (mape < 30) return 'warning';
    return 'poor';
}

function displayComparisonTable(results) {
    const tbody = document.getElementById('comparisonTableBody');
    tbody.innerHTML = '';
    
    const modelNames = {
        rf: 'Random Forest',
        gbm: 'Gradient Boosting',
        nn: 'Neural Network',
        seasonality: 'Seasonality & Trend',
        wma: 'Weighted Moving Average',
        prophet: 'Prophet',
        exponential: 'Exponential Smoothing',
        arima: 'ARIMA/SARIMA',
        croston: "Croston's Method"
    };
    
    // Add individual models
    Object.keys(results.models).forEach(modelName => {
        const modelResult = results.models[modelName];
        const isExcluded = !results.ensemble.validModels.includes(modelName);
        const row = createTableRow(
            modelNames[modelName],
            modelResult.errors,
            results.ensemble.weights[modelName] || 0,
            isExcluded
        );
        tbody.appendChild(row);
    });
    
    // Add ensemble row
    if (results.ensemble.validModels.length > 0) {
        const ensembleRow = createTableRow(
            'Ensemble',
            results.ensemble.errors,
            1.0,
            false
        );
        tbody.appendChild(ensembleRow);
    }
}

function createTableRow(modelName, errors, weight, isExcluded) {
    const row = document.createElement('tr');
    
    const mapeClass = getMAPEClass(errors.mape);
    const statusBadge = isExcluded 
        ? '<span class="status-badge excluded">Excluded</span>'
        : '<span class="status-badge used">Used</span>';
    
    row.innerHTML = `
        <td><strong>${modelName}</strong></td>
        <td class="${mapeClass}">${errors.mape.toFixed(2)}%</td>
        <td>${errors.mad.toFixed(2)}</td>
        <td>${errors.mse.toFixed(2)}</td>
        <td>${errors.rmse.toFixed(2)}</td>
        <td>${errors.accuracy.toFixed(2)}%</td>
        <td>${(weight * 100).toFixed(2)}%</td>
        <td>${statusBadge}</td>
    `;
    
    return row;
}

function displayChart(results) {
    const ctx = document.getElementById('forecastChart').getContext('2d');
    
    if (chartInstance) {
        chartInstance.destroy();
    }
    
    const { dates, values } = results.historicalData;
    
    // Performance optimization: Limit data points for large datasets
    const MAX_POINTS = 1000; // Maximum points to display for performance
    const MAX_LABELS = 50; // Maximum x-axis labels to show
    
    let processedDates = [...dates];
    let processedValues = [...values];
    let samplingRate = 1;
    let isSampled = false;
    
    // Sample historical data if too large
    if (dates.length > MAX_POINTS) {
        samplingRate = Math.ceil(dates.length / MAX_POINTS);
        const sampledDates = [];
        const sampledValues = [];
        
        // Intelligent sampling: keep every Nth point, but always keep first and last
        for (let i = 0; i < dates.length; i += samplingRate) {
            sampledDates.push(dates[i]);
            sampledValues.push(values[i]);
        }
        
        // Always include the last point
        if (sampledDates[sampledDates.length - 1] !== dates[dates.length - 1]) {
            sampledDates.push(dates[dates.length - 1]);
            sampledValues.push(values[values.length - 1]);
        }
        
        processedDates = sampledDates;
        processedValues = sampledValues;
        isSampled = true;
    }
    
    const allDates = [...processedDates, ...results.forecastDates];
    
    // Sample labels for x-axis to avoid overcrowding
    let labelIndices = [];
    if (allDates.length <= MAX_LABELS) {
        labelIndices = allDates.map((_, i) => i);
    } else {
        const labelStep = Math.ceil(allDates.length / MAX_LABELS);
        for (let i = 0; i < allDates.length; i += labelStep) {
            labelIndices.push(i);
        }
        // Always include last index
        if (labelIndices[labelIndices.length - 1] !== allDates.length - 1) {
            labelIndices.push(allDates.length - 1);
        }
    }
    
    const formattedDates = allDates.map((d, i) => {
        // Only show label for selected indices, empty string otherwise
        return labelIndices.includes(i) ? formatDateForChart(d) : '';
    });
    
    const datasets = [{
        label: 'Actual' + (isSampled ? ` (sampled ${samplingRate}:1)` : ''),
        data: [...processedValues, ...new Array(results.forecastDates.length).fill(null)],
        borderColor: 'rgb(54, 162, 235)',
        backgroundColor: 'rgba(54, 162, 235, 0.1)',
        borderWidth: 2,
        tension: 0.1,
        pointRadius: 0, // Hide points for better performance
        pointHoverRadius: 4,
        pointHitRadius: 5
    }];
    
    // Add ensemble forecast with confidence intervals
    if (results.ensemble.validModels.length > 0) {
        const ensembleForecastData = [...new Array(processedValues.length).fill(null), ...results.ensemble.forecast.slice(-results.forecastDates.length)];
        
        // Add confidence interval bands if available
        if (results.ensemble.confidenceIntervals) {
            const ci = results.ensemble.confidenceIntervals;
            const lowerCI = [...new Array(processedValues.length).fill(null), ...ci.lower.slice(-results.forecastDates.length)];
            const upperCI = [...new Array(processedValues.length).fill(null), ...ci.upper.slice(-results.forecastDates.length)];
            
            // Create filled confidence interval band using Chart.js fill property
            // We'll create the area by having upper CI fill down to lower CI
            
            // Upper confidence bound - this will be the top of the filled area
            datasets.push({
                label: `Upper CI (${(ci.confidenceLevel * 100).toFixed(0)}%)`,
                data: upperCI,
                borderColor: 'rgba(147, 51, 234, 0.4)',
                backgroundColor: 'rgba(147, 51, 234, 0.2)',
                borderWidth: 1,
                borderDash: [3, 3],
                fill: '+2', // Fill down 2 datasets (skipping forecast to reach lower CI)
                pointRadius: 0,
                pointHoverRadius: 0,
                pointHitRadius: 0,
                tension: 0.1,
                order: 4
            });
            
            // Ensemble forecast line (main forecast) - visible line on top of filled area
            datasets.push({
                label: 'Ensemble Forecast',
                data: ensembleForecastData,
                borderColor: 'rgb(147, 51, 234)',
                backgroundColor: 'rgba(147, 51, 234, 0.2)',
                borderWidth: 2.5,
                borderDash: [5, 5],
                tension: 0.1,
                fill: false, // No fill for forecast line itself
                pointRadius: 0,
                pointHoverRadius: 4,
                pointHitRadius: 5,
                order: 2
            });
            
            // Lower confidence bound - this will be the bottom of the filled area
            datasets.push({
                label: `Lower CI (${(ci.confidenceLevel * 100).toFixed(0)}%)`,
                data: lowerCI,
                borderColor: 'rgba(147, 51, 234, 0.4)',
                backgroundColor: 'rgba(147, 51, 234, 0.2)',
                borderWidth: 1,
                borderDash: [3, 3],
                fill: false, // No fill after this (completes the filled area)
                pointRadius: 0,
                pointHoverRadius: 0,
                pointHitRadius: 0,
                tension: 0.1,
                order: 4
            });
        } else {
            // No confidence intervals, just show forecast
            datasets.push({
                label: 'Ensemble Forecast',
                data: ensembleForecastData,
                borderColor: 'rgb(147, 51, 234)',
                backgroundColor: 'rgba(147, 51, 234, 0.1)',
                borderWidth: 2,
                borderDash: [5, 5],
                tension: 0.1,
                pointRadius: 0,
                pointHoverRadius: 4,
                pointHitRadius: 5
            });
        }
    }
    
    // Add individual model forecasts
    const colors = ['rgb(239, 68, 68)', 'rgb(34, 197, 94)', 'rgb(251, 146, 60)', 'rgb(59, 130, 246)'];
    let colorIdx = 0;
    
    Object.keys(results.models).forEach(modelName => {
        if (results.ensemble.validModels.includes(modelName)) {
            const modelResult = results.models[modelName];
            datasets.push({
                label: modelName.toUpperCase(),
                data: [...new Array(processedValues.length).fill(null), ...modelResult.forecast.slice(-results.forecastDates.length)],
                borderColor: colors[colorIdx % colors.length],
                backgroundColor: 'transparent',
                borderWidth: 1.5,
                borderDash: [3, 3],
                tension: 0.1,
                pointRadius: 0,
                pointHoverRadius: 3,
                pointHitRadius: 4
            });
            colorIdx++;
        }
    });
    
    chartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels: formattedDates,
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            animation: {
                duration: 0 // Disable animation for better performance with large datasets
            },
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: {
                    position: 'top',
                    labels: {
                        usePointStyle: true,
                        padding: 15,
                        font: {
                            size: 11
                        }
                    }
                },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    filter: function(tooltipItem) {
                        // Only show tooltip if there's actual data (not null)
                        return tooltipItem.parsed.y !== null;
                    }
                }
            },
            scales: {
                x: {
                    ticks: {
                        maxRotation: 45,
                        minRotation: 45,
                        maxTicksLimit: MAX_LABELS,
                        autoSkip: true,
                        autoSkipPadding: 10
                    },
                    grid: {
                        display: true,
                        drawOnChartArea: true
                    }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        precision: 0
                    }
                }
            },
            elements: {
                line: {
                    borderJoinStyle: 'round'
                }
            }
        }
    });
    
    // Show notification if data was sampled
    if (isSampled) {
        const chartContainer = document.querySelector('.chart-container');
        let notification = chartContainer.querySelector('.sampling-notification');
        if (!notification) {
            notification = document.createElement('div');
            notification.className = 'sampling-notification';
            notification.style.cssText = 'margin-top: 10px; padding: 10px; background: #fff3cd; border: 1px solid #ffc107; border-radius: 6px; color: #856404; font-size: 0.9em;';
            notification.innerHTML = `ℹ️ Large dataset detected (${dates.length.toLocaleString()} points). Chart shows sampled data (${samplingRate}:1 ratio) for better performance. All ${dates.length.toLocaleString()} data points are used for forecasting calculations.`;
            chartContainer.appendChild(notification);
        }
    }
}

function formatDateForChart(dateStr) {
    try {
        const date = new Date(dateStr);
        const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
        return `${monthNames[date.getMonth()]} ${date.getFullYear()}`;
    } catch {
        return dateStr;
    }
}

// ==================== CHART MODAL & EXPORT ====================

function setupChartModalListeners() {
    const openModalBtn = document.getElementById('openChartModalBtn');
    const closeModalBtn = document.getElementById('closeChartModalBtn');
    const chartModal = document.getElementById('chartModal');
    const zoomInBtn = document.getElementById('zoomInBtn');
    const zoomOutBtn = document.getElementById('zoomOutBtn');
    const zoomResetBtn = document.getElementById('zoomResetBtn');
    const exportChartBtn = document.getElementById('exportChartBtn');
    const exportChartModalBtn = document.getElementById('exportChartModalBtn');
    
    // Open modal
    if (openModalBtn) {
        openModalBtn.addEventListener('click', () => {
            if (chartInstance && forecastResults) {
                openChartModal();
            } else {
                alert('No chart data available. Please run a forecast first.');
            }
        });
    }
    
    // Close modal
    if (closeModalBtn) {
        closeModalBtn.addEventListener('click', () => {
            closeChartModal();
        });
    }
    
    // Close on background click
    if (chartModal) {
        chartModal.addEventListener('click', (e) => {
            if (e.target === chartModal) {
                closeChartModal();
            }
        });
    }
    
    // Close on Escape key
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && chartModal && chartModal.style.display !== 'none') {
            closeChartModal();
        }
    });
    
    // Zoom controls
    if (zoomInBtn) {
        zoomInBtn.addEventListener('click', () => {
            currentZoomLevel = Math.min(currentZoomLevel + 0.25, 3);
            applyZoom();
        });
    }
    
    if (zoomOutBtn) {
        zoomOutBtn.addEventListener('click', () => {
            currentZoomLevel = Math.max(currentZoomLevel - 0.25, 0.5);
            applyZoom();
        });
    }
    
    if (zoomResetBtn) {
        zoomResetBtn.addEventListener('click', () => {
            currentZoomLevel = 1;
            applyZoom();
        });
    }
    
    // Export from main chart
    if (exportChartBtn) {
        exportChartBtn.addEventListener('click', () => {
            if (chartInstance) {
                exportChartAsImage(chartInstance);
            } else {
                alert('No chart available to export.');
            }
        });
    }
    
    // Export from modal
    if (exportChartModalBtn) {
        exportChartModalBtn.addEventListener('click', () => {
            if (chartInstanceModal) {
                exportChartAsImage(chartInstanceModal);
            } else if (chartInstance) {
                exportChartAsImage(chartInstance);
            } else {
                alert('No chart available to export.');
            }
        });
    }
}

function openChartModal() {
    const chartModal = document.getElementById('chartModal');
    const modalCanvas = document.getElementById('forecastChartModal');
    
    if (!chartModal || !modalCanvas || !forecastResults) return;
    
    chartModal.style.display = 'flex';
    currentZoomLevel = 1;
    
    // Create chart in modal (use full dataset for modal, no sampling)
    createModalChart();
    updateZoomDisplay();
}

function closeChartModal() {
    const chartModal = document.getElementById('chartModal');
    if (chartModal) {
        chartModal.style.display = 'none';
    }
    
    // Destroy modal chart instance
    if (chartInstanceModal) {
        chartInstanceModal.destroy();
        chartInstanceModal = null;
    }
    
    currentZoomLevel = 1;
}

function createModalChart() {
    const modalCanvas = document.getElementById('forecastChartModal');
    if (!modalCanvas || !forecastResults) return;
    
    // Destroy existing modal chart
    if (chartInstanceModal) {
        chartInstanceModal.destroy();
    }
    
    const ctx = modalCanvas.getContext('2d');
    const { dates, values } = forecastResults.historicalData;
    
    // For modal, use more data points but still limit for very large datasets
    const MAX_POINTS_MODAL = 2000;
    let processedDates = [...dates];
    let processedValues = [...values];
    
    if (dates.length > MAX_POINTS_MODAL) {
        const samplingRate = Math.ceil(dates.length / MAX_POINTS_MODAL);
        const sampledDates = [];
        const sampledValues = [];
        
        for (let i = 0; i < dates.length; i += samplingRate) {
            sampledDates.push(dates[i]);
            sampledValues.push(values[i]);
        }
        
        if (sampledDates[sampledDates.length - 1] !== dates[dates.length - 1]) {
            sampledDates.push(dates[dates.length - 1]);
            sampledValues.push(values[values.length - 1]);
        }
        
        processedDates = sampledDates;
        processedValues = sampledValues;
    }
    
    const allDates = [...processedDates, ...forecastResults.forecastDates];
    const formattedDates = allDates.map(d => formatDateForChart(d));
    
    const datasets = [{
        label: 'Actual',
        data: [...processedValues, ...new Array(forecastResults.forecastDates.length).fill(null)],
        borderColor: 'rgb(54, 162, 235)',
        backgroundColor: 'rgba(54, 162, 235, 0.1)',
        borderWidth: 2,
        tension: 0.1,
        pointRadius: 0,
        pointHoverRadius: 4,
        pointHitRadius: 5
    }];
    
    // Add ensemble forecast with confidence intervals
    if (forecastResults.ensemble.validModels.length > 0) {
        const ensembleForecastData = [...new Array(processedValues.length).fill(null), ...forecastResults.ensemble.forecast.slice(-forecastResults.forecastDates.length)];
        
        if (forecastResults.ensemble.confidenceIntervals) {
            const ci = forecastResults.ensemble.confidenceIntervals;
            const lowerCI = [...new Array(processedValues.length).fill(null), ...ci.lower.slice(-forecastResults.forecastDates.length)];
            const upperCI = [...new Array(processedValues.length).fill(null), ...ci.upper.slice(-forecastResults.forecastDates.length)];
            
            datasets.push({
                label: `Upper CI (${(ci.confidenceLevel * 100).toFixed(0)}%)`,
                data: upperCI,
                borderColor: 'rgba(147, 51, 234, 0.4)',
                backgroundColor: 'rgba(147, 51, 234, 0.2)',
                borderWidth: 1,
                borderDash: [3, 3],
                fill: '+2',
                pointRadius: 0,
                pointHoverRadius: 0,
                pointHitRadius: 0,
                tension: 0.1,
                order: 4
            });
            
            datasets.push({
                label: 'Ensemble Forecast',
                data: ensembleForecastData,
                borderColor: 'rgb(147, 51, 234)',
                backgroundColor: 'rgba(147, 51, 234, 0.2)',
                borderWidth: 2.5,
                borderDash: [5, 5],
                tension: 0.1,
                fill: false,
                pointRadius: 0,
                pointHoverRadius: 4,
                pointHitRadius: 5,
                order: 2
            });
            
            datasets.push({
                label: `Lower CI (${(ci.confidenceLevel * 100).toFixed(0)}%)`,
                data: lowerCI,
                borderColor: 'rgba(147, 51, 234, 0.4)',
                backgroundColor: 'rgba(147, 51, 234, 0.2)',
                borderWidth: 1,
                borderDash: [3, 3],
                fill: false,
                pointRadius: 0,
                pointHoverRadius: 0,
                pointHitRadius: 0,
                tension: 0.1,
                order: 4
            });
        } else {
            datasets.push({
                label: 'Ensemble Forecast',
                data: ensembleForecastData,
                borderColor: 'rgb(147, 51, 234)',
                backgroundColor: 'rgba(147, 51, 234, 0.1)',
                borderWidth: 2,
                borderDash: [5, 5],
                tension: 0.1,
                pointRadius: 0,
                pointHoverRadius: 4,
                pointHitRadius: 5
            });
        }
    }
    
    // Add individual model forecasts
    const colors = ['rgb(239, 68, 68)', 'rgb(34, 197, 94)', 'rgb(251, 146, 60)', 'rgb(59, 130, 246)'];
    let colorIdx = 0;
    
    Object.keys(forecastResults.models).forEach(modelName => {
        if (forecastResults.ensemble.validModels.includes(modelName)) {
            const modelResult = forecastResults.models[modelName];
            datasets.push({
                label: modelName.toUpperCase(),
                data: [...new Array(processedValues.length).fill(null), ...modelResult.forecast.slice(-forecastResults.forecastDates.length)],
                borderColor: colors[colorIdx % colors.length],
                backgroundColor: 'transparent',
                borderWidth: 1.5,
                borderDash: [3, 3],
                tension: 0.1,
                pointRadius: 0,
                pointHoverRadius: 3,
                pointHitRadius: 4
            });
            colorIdx++;
        }
    });
    
    chartInstanceModal = new Chart(ctx, {
        type: 'line',
        data: {
            labels: formattedDates,
            datasets: datasets
        },
        options: {
            responsive: true,
            maintainAspectRatio: true,
            animation: {
                duration: 0
            },
            interaction: {
                mode: 'index',
                intersect: false
            },
            plugins: {
                legend: {
                    position: 'top',
                    labels: {
                        usePointStyle: true,
                        padding: 15,
                        font: {
                            size: 12
                        }
                    }
                },
                tooltip: {
                    mode: 'index',
                    intersect: false,
                    filter: function(tooltipItem) {
                        return tooltipItem.parsed.y !== null;
                    }
                }
            },
            scales: {
                x: {
                    ticks: {
                        maxRotation: 45,
                        minRotation: 45,
                        autoSkip: true,
                        autoSkipPadding: 10
                    },
                    grid: {
                        display: true,
                        drawOnChartArea: true
                    }
                },
                y: {
                    beginAtZero: true,
                    ticks: {
                        precision: 0
                    }
                }
            },
            elements: {
                line: {
                    borderJoinStyle: 'round'
                }
            }
        }
    });
}

function applyZoom() {
    const modalCanvas = document.getElementById('forecastChartModal');
    if (modalCanvas && chartInstanceModal) {
        modalCanvas.style.transform = `scale(${currentZoomLevel})`;
        updateZoomDisplay();
    }
}

function updateZoomDisplay() {
    const zoomLevelSpan = document.getElementById('zoomLevel');
    if (zoomLevelSpan) {
        zoomLevelSpan.textContent = `${Math.round(currentZoomLevel * 100)}%`;
    }
}

function exportChartAsImage(chart) {
    if (!chart) {
        alert('No chart available to export.');
        return;
    }
    
    try {
        // Get the canvas
        const canvas = chart.canvas;
        
        // Create a new canvas for export with high resolution (landscape/horizontal)
        const exportCanvas = document.createElement('canvas');
        const ctx = exportCanvas.getContext('2d');
        
        // Set dimensions for landscape/horizontal export (wider than tall)
        const width = 1920; // High resolution width
        const height = 1080; // High resolution height (16:9 aspect ratio)
        
        exportCanvas.width = width;
        exportCanvas.height = height;
        
        // Fill white background
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, width, height);
        
        // Scale and draw the chart
        const scaleX = width / canvas.width;
        const scaleY = height / canvas.height;
        const scale = Math.min(scaleX, scaleY) * 0.9; // 90% to leave some margin
        
        const x = (width - canvas.width * scale) / 2;
        const y = (height - canvas.height * scale) / 2;
        
        ctx.drawImage(canvas, x, y, canvas.width * scale, canvas.height * scale);
        
        // Convert to blob and download
        exportCanvas.toBlob((blob) => {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.download = `forecast_chart_${new Date().toISOString().split('T')[0]}.png`;
            link.href = url;
            link.click();
            URL.revokeObjectURL(url);
        }, 'image/png');
        
    } catch (error) {
        console.error('Error exporting chart:', error);
        alert('Error exporting chart. Please try again.');
    }
}

function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function displayBatchResults(results) {
    // For batch results, show a summary table
    const ensembleCard = document.getElementById('ensembleCard');
    ensembleCard.style.display = 'none';
    
    const modelCardsContainer = document.getElementById('modelCards');
    let summaryText = `Batch processing complete: ${results.results.length} SKU(s) processed successfully.`;
    if (results.failedSkus && results.failedSkus.length > 0) {
        summaryText += ` ${results.failedSkus.length} SKU(s) failed.`;
    }
    summaryText += ' Use export to view detailed results.';
    modelCardsContainer.innerHTML = `<p>${summaryText}</p>`;
    
    // Show failed SKUs if any
    if (results.failedSkus && results.failedSkus.length > 0) {
        const failedDiv = document.createElement('div');
        failedDiv.style.cssText = 'margin-top: 15px; padding: 15px; background: #fee; border: 2px solid #fcc; border-radius: 8px;';
        failedDiv.innerHTML = `<h4 style="color: #c0392b; margin-bottom: 10px;">Failed SKUs (${results.failedSkus.length}):</h4><ul style="margin: 0; padding-left: 20px;">`;
        results.failedSkus.forEach(failed => {
            failedDiv.innerHTML += `<li style="margin: 5px 0;"><strong>${failed.sku}</strong>: ${failed.reason}</li>`;
        });
        failedDiv.innerHTML += '</ul>';
        modelCardsContainer.appendChild(failedDiv);
    }
    
    // Create batch summary table
    const tbody = document.getElementById('comparisonTableBody');
    tbody.innerHTML = '';
    
    if (results.results.length === 0) {
        const row = document.createElement('tr');
        row.innerHTML = '<td colspan="8" style="text-align: center; padding: 20px; color: #c0392b;"><strong>No forecasts were generated. Please check the console for errors.</strong></td>';
        tbody.appendChild(row);
    } else {
        results.results.forEach(result => {
            const row = document.createElement('tr');
            const avgMAPE = result.ensemble.errors.mape;
            row.innerHTML = `
                <td><strong>${result.sku}</strong></td>
                <td>${avgMAPE.toFixed(2)}%</td>
                <td>${result.ensemble.errors.mad.toFixed(2)}</td>
                <td>${result.ensemble.errors.mse.toFixed(2)}</td>
                <td>${result.ensemble.errors.rmse.toFixed(2)}</td>
                <td>${result.ensemble.errors.accuracy.toFixed(2)}%</td>
                <td>100%</td>
                <td><span class="status-badge used">Complete</span></td>
            `;
            tbody.appendChild(row);
        });
    }
    
    // Hide chart for batch
    document.querySelector('.chart-container').style.display = 'none';
}

// ==================== EXPORT FUNCTIONALITY ====================

function exportCSV() {
    if (!forecastResults) return;
    
    if (forecastResults.type === 'sku') {
        exportSKUCSV(forecastResults);
    } else {
        exportBatchCSV(forecastResults);
    }
}

function exportSKUCSV(results) {
    const { dates, values } = results.historicalData;
    const allDates = [...dates, ...results.forecastDates];
    const modelNames = Object.keys(results.models);
    
    // Create CSV content with confidence intervals
    let csv = 'Date,Actual,Ensemble_Forecast,Ensemble_Lower_CI,Ensemble_Upper_CI';
    modelNames.forEach(name => csv += `,${name.toUpperCase()}`);
    csv += '\n';
    
    // Add data rows
    for (let i = 0; i < allDates.length; i++) {
        csv += `${allDates[i]},`;
        
        if (i < values.length) {
            csv += `${values[i]},`;
        } else {
            csv += `,`;
        }
        
        if (results.ensemble.forecast[i] !== undefined) {
            csv += `${results.ensemble.forecast[i].toFixed(2)},`;
            
            // Add confidence intervals if available
            if (results.ensemble.confidenceIntervals) {
                csv += `${results.ensemble.confidenceIntervals.lower[i]?.toFixed(2) || ''},`;
                csv += `${results.ensemble.confidenceIntervals.upper[i]?.toFixed(2) || ''},`;
            } else {
                csv += `,`;
                csv += `,`;
            }
        } else {
            csv += `,,,`;
        }
        
        modelNames.forEach(name => {
            const forecast = results.models[name].forecast[i];
            csv += forecast !== undefined ? `${forecast.toFixed(2)},` : `,`;
        });
        
        csv += '\n';
    }
    
    // Add metrics section
    csv += '\nModel,MAPE,MAD,MSE,RMSE,Accuracy,Weight,Status\n';
    
    modelNames.forEach(name => {
        const modelResult = results.models[name];
        const isExcluded = !results.ensemble.validModels.includes(name);
        const weight = results.ensemble.weights[name] || 0;
        csv += `${name},${modelResult.errors.mape.toFixed(2)},${modelResult.errors.mad.toFixed(2)},`;
        csv += `${modelResult.errors.mse.toFixed(2)},${modelResult.errors.rmse.toFixed(2)},`;
        csv += `${modelResult.errors.accuracy.toFixed(2)},${(weight * 100).toFixed(2)}%,`;
        csv += `${isExcluded ? 'Excluded' : 'Used'}\n`;
    });
    
    // Add ensemble metrics
    csv += `Ensemble,${results.ensemble.errors.mape.toFixed(2)},${results.ensemble.errors.mad.toFixed(2)},`;
    csv += `${results.ensemble.errors.mse.toFixed(2)},${results.ensemble.errors.rmse.toFixed(2)},`;
    csv += `${results.ensemble.errors.accuracy.toFixed(2)},100%,Used\n`;
    
    downloadFile(csv, 'forecast_results.csv', 'text/csv');
}

function exportBatchCSV(results) {
    let csv = 'SKU,Date,Actual,Ensemble';
    
    const modelNames = [...new Set(results.results.flatMap(r => Object.keys(r.models)))];
    modelNames.forEach(name => csv += `,${name.toUpperCase()}`);
    csv += ',MAPE,MAD,MSE,RMSE,Accuracy\n';
    
    results.results.forEach(result => {
        const { dates, values } = result.historicalData;
        const allDates = [...dates, ...result.forecastDates];
        
        for (let i = 0; i < allDates.length; i++) {
            csv += `${result.sku},${allDates[i]},`;
            
            if (i < values.length) {
                csv += `${values[i]},`;
            } else {
                csv += `,`;
            }
            
            csv += `${result.ensemble.forecast[i]?.toFixed(2) || ''},`;
            
            modelNames.forEach(name => {
                const forecast = result.models[name]?.forecast[i];
                csv += forecast !== undefined ? `${forecast.toFixed(2)},` : `,`;
            });
            
            if (i === allDates.length - 1) {
                csv += `${result.ensemble.errors.mape.toFixed(2)},${result.ensemble.errors.mad.toFixed(2)},`;
                csv += `${result.ensemble.errors.mse.toFixed(2)},${result.ensemble.errors.rmse.toFixed(2)},`;
                csv += `${result.ensemble.errors.accuracy.toFixed(2)}`;
            }
            
            csv += '\n';
        }
    });
    
    downloadFile(csv, 'batch_forecast_results.csv', 'text/csv');
}

function exportExcel() {
    if (!forecastResults) return;
    
    if (forecastResults.type === 'sku') {
        exportSKUExcel(forecastResults);
    } else {
        exportBatchExcel(forecastResults);
    }
}

function exportSKUExcel(results) {
    const wb = XLSX.utils.book_new();
    
    // Forecast sheet
    const { dates, values } = results.historicalData;
    const allDates = [...dates, ...results.forecastDates];
    const modelNames = Object.keys(results.models);
    
    const forecastData = [['Date', 'Actual', 'Ensemble_Forecast', 'Ensemble_Lower_CI', 'Ensemble_Upper_CI', ...modelNames.map(n => n.toUpperCase())]];
    
    for (let i = 0; i < allDates.length; i++) {
        const row = [allDates[i]];
        row.push(i < values.length ? values[i] : '');
        row.push(results.ensemble.forecast[i]?.toFixed(2) || '');
        
        // Add confidence intervals if available
        if (results.ensemble.confidenceIntervals) {
            row.push(results.ensemble.confidenceIntervals.lower[i]?.toFixed(2) || '');
            row.push(results.ensemble.confidenceIntervals.upper[i]?.toFixed(2) || '');
        } else {
            row.push('');
            row.push('');
        }
        
        modelNames.forEach(name => {
            row.push(results.models[name].forecast[i]?.toFixed(2) || '');
        });
        forecastData.push(row);
    }
    
    forecastData.push([]);
    forecastData.push(['Model', 'MAPE', 'MAD', 'MSE', 'RMSE', 'Accuracy', 'Weight', 'Status']);
    
    modelNames.forEach(name => {
        const modelResult = results.models[name];
        const isExcluded = !results.ensemble.validModels.includes(name);
        const weight = results.ensemble.weights[name] || 0;
        forecastData.push([
            name,
            modelResult.errors.mape.toFixed(2),
            modelResult.errors.mad.toFixed(2),
            modelResult.errors.mse.toFixed(2),
            modelResult.errors.rmse.toFixed(2),
            modelResult.errors.accuracy.toFixed(2),
            (weight * 100).toFixed(2) + '%',
            isExcluded ? 'Excluded' : 'Used'
        ]);
    });
    
    forecastData.push([
        'Ensemble',
        results.ensemble.errors.mape.toFixed(2),
        results.ensemble.errors.mad.toFixed(2),
        results.ensemble.errors.mse.toFixed(2),
        results.ensemble.errors.rmse.toFixed(2),
        results.ensemble.errors.accuracy.toFixed(2),
        '100%',
        'Used'
    ]);
    
    const ws = XLSX.utils.aoa_to_sheet(forecastData);
    XLSX.utils.book_append_sheet(wb, ws, 'Forecast');
    
    XLSX.writeFile(wb, 'forecast_results.xlsx');
}

function exportBatchExcel(results) {
    const wb = XLSX.utils.book_new();
    
    const modelNames = [...new Set(results.results.flatMap(r => Object.keys(r.models)))];
    const batchData = [['SKU', 'Date', 'Actual', 'Ensemble', ...modelNames.map(n => n.toUpperCase()), 'MAPE', 'MAD', 'MSE', 'RMSE', 'Accuracy']];
    
    results.results.forEach(result => {
        const { dates, values } = result.historicalData;
        const allDates = [...dates, ...result.forecastDates];
        
        for (let i = 0; i < allDates.length; i++) {
            const row = [result.sku, allDates[i]];
            row.push(i < values.length ? values[i] : '');
            row.push(result.ensemble.forecast[i]?.toFixed(2) || '');
            
            modelNames.forEach(name => {
                row.push(result.models[name]?.forecast[i]?.toFixed(2) || '');
            });
            
            if (i === allDates.length - 1) {
                row.push(
                    result.ensemble.errors.mape.toFixed(2),
                    result.ensemble.errors.mad.toFixed(2),
                    result.ensemble.errors.mse.toFixed(2),
                    result.ensemble.errors.rmse.toFixed(2),
                    result.ensemble.errors.accuracy.toFixed(2)
                );
            } else {
                row.push('', '', '', '', '');
            }
            
            batchData.push(row);
        }
    });
    
    const ws = XLSX.utils.aoa_to_sheet(batchData);
    XLSX.utils.book_append_sheet(wb, ws, 'Batch Forecast');
    
    XLSX.writeFile(wb, 'batch_forecast_results.xlsx');
}

function downloadFile(content, filename, mimeType) {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
}
