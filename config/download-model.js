const https = require('https');
const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const MODEL_URL = 'https://huggingface.co/AtomicChat/ornith-9b-GGUF/resolve/main/ornith-9b-Q4_K_M.gguf';
const DEST_DIR = path.join(__dirname, '..', 'models', 'gguf');
const DEST_FILE = path.join(DEST_DIR, 'ornith-9b-Q4_K_M.gguf');
const MODELFILE_PATH = path.join(__dirname, '..', 'models', 'Modelfile');

if (!fs.existsSync(DEST_DIR)) {
    fs.mkdirSync(DEST_DIR, { recursive: true });
}

console.log(`Starting download of Ornith-9B model to ${DEST_FILE}...`);
console.log('This is a 5.6GB file and may take a while depending on your connection.');

function downloadFile(url, dest) {
    return new Promise((resolve, reject) => {
        if (fs.existsSync(dest)) {
            console.log('Model file already exists! Skipping download.');
            return resolve();
        }

        const file = fs.createWriteStream(dest);

        // Initial request to handle redirects
        https.get(url, (response) => {
            if (response.statusCode === 301 || response.statusCode === 302) {
                return downloadFile(response.headers.location, dest).then(resolve).catch(reject);
            }

            if (response.statusCode !== 200) {
                return reject(new Error(`Failed to get '${url}' (${response.statusCode})`));
            }

            const totalSize = parseInt(response.headers['content-length'], 10);
            let downloadedSize = 0;

            response.on('data', (chunk) => {
                downloadedSize += chunk.length;
                const percent = ((downloadedSize / totalSize) * 100).toFixed(2);
                // Print progress every ~50MB to avoid console spam
                if (downloadedSize % (50 * 1024 * 1024) < chunk.length) {
                    process.stdout.write(`\rDownloading: ${percent}% (${(downloadedSize / (1024 * 1024)).toFixed(1)}MB / ${(totalSize / (1024 * 1024)).toFixed(1)}MB)`);
                }
            });

            response.pipe(file);

            file.on('finish', () => {
                process.stdout.write(`\rDownloading: 100% (${(totalSize / (1024 * 1024)).toFixed(1)}MB)      \n`);
                file.close(resolve);
            });
        }).on('error', (err) => {
            fs.unlinkSync(dest); // Delete partial file
            reject(err);
        });
    });
}

function installToOllama() {
    console.log('\nImporting model to Ollama as "zero-planner"...');
    try {
        const output = execSync(`ollama create zero-planner -f "${MODELFILE_PATH}"`, { stdio: 'inherit' });
        console.log('\n[SUCCESS] Model installed in Ollama successfully!');
    } catch (error) {
        console.error('\n[ERROR] Failed to run ollama create. Ensure Ollama is installed and running.', error.message);
    }
}

downloadFile(MODEL_URL, DEST_FILE)
    .then(() => {
        installToOllama();
        console.log('All model setup tasks completed.');
    })
    .catch((err) => {
        console.error('\n[ERROR] Download failed:', err);
    });
