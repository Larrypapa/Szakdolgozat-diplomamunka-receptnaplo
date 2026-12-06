import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import { openDb, DB_PATH } from './connection.js';
import { createSchema } from './schema.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const INGREDIENTS_PATH = path.join(__dirname, '../ingredients.json');

async function setupDatabase() {
    try {
        await fs.unlink(DB_PATH);
        console.log(`Régi adatbázisfájl törölve: ${DB_PATH}`);
    } catch (err: any) {
        if (err.code !== 'ENOENT') {
            throw err;
        }
    }

    const db = await openDb();
    console.log("Adatbázis kapcsolat sikeres. Foreign keys bekapcsolva.");

    await createSchema(db);
    console.log("Adatbázis séma (táblák) nulláról létrehozva a CHECK szabályokkal.");

    await db.run(`INSERT INTO users (id, username) VALUES (1, 'demo_user')`);
    console.log("Demo felhasználó (id: 1) sikeresen létrehozva.");

    const rawData = await fs.readFile(INGREDIENTS_PATH, 'utf8');
    let ingredients;
    
    try {
        ingredients = JSON.parse(rawData);
    } catch (e) {
        throw new Error("Az ingredients.json fájl nem érvényes JSON formátumú!");
    }

    if (!Array.isArray(ingredients)) {
        throw new Error("Hiba: Az ingredients.json tartalmának egy tömbnek (Array) kell lennie!");
    }

    const insertStmt = await db.prepare(`
        INSERT INTO ingredients (id, nev, kaloria, feherje, szenhidrat, zsir)
        VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (let i = 0; i < ingredients.length; i++) {
        const ing = ingredients[i];
        if (!ing.id || !ing.nev) {
            throw new Error(`Hiba az alapanyag beolvasásakor (index: ${i}): Hiányzik az 'id' vagy 'nev' mező. Adat: ${JSON.stringify(ing)}`);
        }
        await insertStmt.run(ing.id, ing.nev, ing.kaloria, ing.feherje, ing.szenhidrat, ing.zsir);
    }
    await insertStmt.finalize();

    console.log(`Sikeresen beolvasva és adatbázisba mentve ${ingredients.length} alapanyag.`);
    console.log("Adatbázis inicializálás és seedelés KÉSZ.");
}

setupDatabase().catch(err => {
    console.error("Végzetes hiba az adatbázis beállításakor:", err.message);
    process.exit(1);
});