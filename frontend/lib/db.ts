import * as duckdb from '@duckdb/duckdb-wasm';

const MANUAL_BUNDLES: duckdb.DuckDBBundles = {
    mvp: {
        mainModule: '/duckdb-wasm/duckdb-mvp.wasm',
        mainWorker: '/duckdb-wasm/duckdb-browser-mvp.worker.js',
    },
    eh: {
        mainModule: '/duckdb-wasm/duckdb-eh.wasm',
        mainWorker: '/duckdb-wasm/duckdb-browser-eh.worker.js',
    },
};

let dbProvider: duckdb.AsyncDuckDB | null = null;
let initPromise: Promise<duckdb.AsyncDuckDB> | null = null;

export async function initDuckDB(): Promise<duckdb.AsyncDuckDB> {
    if (dbProvider) return dbProvider;
    if (initPromise) return initPromise;

    initPromise = (async () => {
        // We use duckdb-wasm JSDelivr CDN purely for loading the bundles 
        // if they are not hosted locally.
        const JSDELIVR_BUNDLES = await duckdb.selectBundle({
            mvp: {
                mainModule: 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.28.0/dist/duckdb-mvp.wasm',
                mainWorker: 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.28.0/dist/duckdb-browser-mvp.worker.js',
            },
            eh: {
                mainModule: 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.28.0/dist/duckdb-eh.wasm',
                mainWorker: 'https://cdn.jsdelivr.net/npm/@duckdb/duckdb-wasm@1.28.0/dist/duckdb-browser-eh.worker.js',
            },
        });

        const worker = await duckdb.createWorker(JSDELIVR_BUNDLES.mainWorker!);
        const logger = new duckdb.ConsoleLogger();
        const db = new duckdb.AsyncDuckDB(logger, worker);
        await db.instantiate(JSDELIVR_BUNDLES.mainModule, JSDELIVR_BUNDLES.pthreadWorker);

        dbProvider = db;
        
        // Load initial dummy data
        const conn = await db.connect();
        
        try {
            await db.registerFileURL('sales_q3.csv', '/data/sales_q3.csv', duckdb.DuckDBDataProtocol.HTTP, false);
            await conn.query(`
                CREATE TABLE sales_q3 AS SELECT * FROM read_csv_auto('sales_q3.csv');
            `);
        } catch (e) {
            console.warn('Failed to load mock CSV', e);
        }

        await conn.query(`
            CREATE TABLE revenue (month VARCHAR, amount INTEGER);
            INSERT INTO revenue VALUES
                ('Jan', 4000), ('Feb', 3000), ('Mar', 5000),
                ('Apr', 4500), ('May', 6000), ('Jun', 5500);
            
            CREATE TABLE metrics (name VARCHAR, value VARCHAR, change VARCHAR);
            INSERT INTO metrics VALUES
                ('Total Users', '24,592', '+12.5%');
        `);
        await conn.close();

        return db;
    })();

    return initPromise;
}

export async function queryData(sql: string) {
    const db = await initDuckDB();
    const conn = await db.connect();
    const result = await conn.query(sql);
    await conn.close();
    
    return result.toArray().map((row) => row.toJSON());
}
