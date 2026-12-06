import { Database } from 'sqlite';

export async function createSchema(db: Database): Promise<void> {
    await db.exec(`
        CREATE TABLE users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT NOT NULL
        );

        CREATE TABLE ingredients (
            id TEXT PRIMARY KEY,
            nev TEXT NOT NULL,
            kaloria REAL,
            feherje REAL,
            szenhidrat REAL,
            zsir REAL
        );

        CREATE TABLE recipes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            nev TEXT NOT NULL,
            alap_adagszam INTEGER NOT NULL CHECK (alap_adagszam > 0),
            FOREIGN KEY (user_id) REFERENCES users(id)
        );

        CREATE TABLE recipe_ingredients (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            recipe_id INTEGER NOT NULL,
            ingredient_id TEXT NOT NULL,
            mennyiseg_grammban REAL NOT NULL CHECK (mennyiseg_grammban > 0),
            FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE,
            FOREIGN KEY (ingredient_id) REFERENCES ingredients(id)
        );

        CREATE TABLE diary_entries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            recipe_id INTEGER,
            date TEXT NOT NULL,
            consumed_adag REAL NOT NULL CHECK (consumed_adag > 0),
            snapshot_data TEXT NOT NULL,
            FOREIGN KEY (user_id) REFERENCES users(id),
            FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
        );
    `);
}
