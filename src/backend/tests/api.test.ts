import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import sqlite3 from 'sqlite3';
import { open, Database } from 'sqlite';
import { createApp } from '../src/app.js';
import { createSchema } from '../src/db/schema.js';
import fs from 'fs/promises';
import path from 'path';

let db: Database;
let app: any;

beforeAll(async () => {
    db = await open({ filename: ':memory:', driver: sqlite3.Database });
    await db.exec('PRAGMA foreign_keys = ON;');
    await createSchema(db);
    await db.run(`INSERT INTO users (id, username) VALUES (1, 'demo_user')`);

    const rawData = await fs.readFile(path.resolve(__dirname, '../src/ingredients.json'), 'utf8');
    const ingredients = JSON.parse(rawData);
    const insertStmt = await db.prepare('INSERT INTO ingredients (id, nev, kaloria, feherje, szenhidrat, zsir) VALUES (?, ?, ?, ?, ?, ?)');
    for (const ing of ingredients) {
        await insertStmt.run(ing.id, ing.nev, ing.kaloria, ing.feherje, ing.szenhidrat, ing.zsir);
    }
    await insertStmt.finalize();

    app = createApp(db);
});

afterAll(async () => {
    await db.close(); 
});

describe('Étkezésnapló API Integrációs Tesztek (Historikus védelem)', () => {
    let letrehozottReceptId: number;
    let letrehozottNaploId: number;
    const tesztDatum = '2026-11-06';
    let eredetiKaloria: number;

    it('1. Recept létrehozása és naplózása (Snapshot teszt előkészítése)', async () => {

        const recipeRes = await request(app).post('/api/recipes').send({
            nev: 'Teszt Tojás', alap_adagszam: 1,
            hozzavalok: [{ ingredient_id: '01123', mennyiseg_grammban: 100 }]
        });
        expect(recipeRes.status).toBe(201);
        letrehozottReceptId = recipeRes.body.id;

        const diaryRes = await request(app).post('/api/diary').send({
            recipe_id: letrehozottReceptId, consumed_adag: 1, date: tesztDatum
        });
        expect(diaryRes.status).toBe(201);
        letrehozottNaploId = diaryRes.body.id;

        const checkRes = await request(app).get(`/api/diary?date=${tesztDatum}`);
        eredetiKaloria = checkRes.body.napiOsszesito.kaloria;
        expect(eredetiKaloria).toBe(143.0); 
    });

    it('2. A recept utólagos módosítása NEM változtatja meg a már elmentett napló tápértékét (Szakdolgozat magja!)', async () => {
   
        const updateRes = await request(app).put(`/api/recipes/${letrehozottReceptId}`).send({
            nev: 'Teszt Tojás Módosított', alap_adagszam: 1,
            hozzavalok: [{ ingredient_id: '01123', mennyiseg_grammban: 1000 }]
        });
        expect(updateRes.status).toBe(200);

        const checkRes = await request(app).get(`/api/diary?date=${tesztDatum}`);
        expect(checkRes.body.napiOsszesito.kaloria).toBe(eredetiKaloria);
        expect(checkRes.body.bejegyzesek[0].recipe_name).toBe('Teszt Tojás'); 
    });

    it('3. Napló szerkesztése és törlése frissíti a napi összesítést', async () => {
       
        const putRes = await request(app).put(`/api/diary/${letrehozottNaploId}`).send({
            consumed_adag: 2, date: tesztDatum
        });
        expect(putRes.status).toBe(200);

        let checkRes = await request(app).get(`/api/diary?date=${tesztDatum}`);
    
        expect(checkRes.body.napiOsszesito.kaloria).toBe(286.0);

        const delRes = await request(app).delete(`/api/diary/${letrehozottNaploId}`);
        expect(delRes.status).toBe(200);

        checkRes = await request(app).get(`/api/diary?date=${tesztDatum}`);
        expect(checkRes.body.napiOsszesito.kaloria).toBe(0);
        expect(checkRes.body.bejegyzesek.length).toBe(0);
    });

    it('4. A recept API a vajas rántotta teljes és adagonkénti kalóriáját adja vissza', async () => {
        const recipeRes = await request(app).post('/api/recipes').send({
            nev: 'Vajas rántotta API-teszt',
            alap_adagszam: 2,
            hozzavalok: [
                { ingredient_id: '01123', mennyiseg_grammban: 150 },
                { ingredient_id: '01001', mennyiseg_grammban: 10 },
                { ingredient_id: '02047', mennyiseg_grammban: 2 }
            ]
        });
        expect(recipeRes.status).toBe(201);

        const detailRes = await request(app).get(`/api/recipes/${recipeRes.body.id}`);
        expect(detailRes.status).toBe(200);
        expect(detailRes.body.tapertek.osszesen.kaloria).toBe(286.2);
        expect(detailRes.body.tapertek.adagonkent.kaloria).toBe(143.1);
    });

    it('5. Hibás receptadatok és érvénytelen naplódátum esetén 400-at ad', async () => {
        const emptyIngredientsRes = await request(app).post('/api/recipes').send({
            nev: 'Üres recept',
            alap_adagszam: 1,
            hozzavalok: []
        });
        expect(emptyIngredientsRes.status).toBe(400);

        const unknownIngredientRes = await request(app).post('/api/recipes').send({
            nev: 'Nem létező alapanyag',
            alap_adagszam: 1,
            hozzavalok: [{ ingredient_id: 'non-existent', mennyiseg_grammban: 10 }]
        });
        expect(unknownIngredientRes.status).toBe(400);

        for (const amount of [0, -1]) {
            const invalidAmountRes = await request(app).post('/api/recipes').send({
                nev: 'Hibás mennyiség',
                alap_adagszam: 1,
                hozzavalok: [{ ingredient_id: '01001', mennyiseg_grammban: amount }]
            });
            expect(invalidAmountRes.status).toBe(400);
        }

        const invalidDateRes = await request(app).post('/api/diary').send({
            recipe_id: 1,
            consumed_adag: 1,
            date: '2026-02-30'
        });
        expect(invalidDateRes.status).toBe(400);
    });

    it('6. A részleges makróadatokat a recept API teljesen jelzi', async () => {
        const recipeRes = await request(app).post('/api/recipes').send({
            nev: 'Feketeborsos API-teszt',
            alap_adagszam: 1,
            hozzavalok: [
                { ingredient_id: '01123', mennyiseg_grammban: 100 },
                { ingredient_id: '02030', mennyiseg_grammban: 5 }
            ]
        });
        expect(recipeRes.status).toBe(201);

        const detailRes = await request(app).get(`/api/recipes/${recipeRes.body.id}`);
        expect(detailRes.status).toBe(200);
        expect(detailRes.body.tapertek.osszesen.kaloria).toBe(155.55);
        expect(detailRes.body.tapertek.osszesen.feherje).toBe(13.08);
        expect(detailRes.body.tapertek.osszesen.szenhidrat).toBeNull();
        expect(detailRes.body.tapertek.osszesen.zsir).toBeNull();
        expect(detailRes.body.tapertek.ismertReszosszeg).toEqual({
            kaloria: 155.55,
            feherje: 13.08,
            szenhidrat: 0.72,
            zsir: 9.51
        });
        expect(detailRes.body.tapertek.hianyosAlapanyagok).toContain('Feketebors (őrölt)');
    });

    it('7. A recept módosítása és törlése sem változtatja meg a napló snapshotját', async () => {
        const date = '2026-11-07';
        const recipeRes = await request(app).post('/api/recipes').send({
            nev: 'Snapshot védelem API-teszt',
            alap_adagszam: 1,
            hozzavalok: [
                { ingredient_id: '01123', mennyiseg_grammban: 100 },
                { ingredient_id: '01001', mennyiseg_grammban: 10 }
            ]
        });
        expect(recipeRes.status).toBe(201);

        const diaryRes = await request(app).post('/api/diary').send({
            recipe_id: recipeRes.body.id,
            consumed_adag: 1,
            date
        });
        expect(diaryRes.status).toBe(201);

        const initialDiaryRes = await request(app).get(`/api/diary?date=${date}`);
        const initialEntry = initialDiaryRes.body.bejegyzesek[0];
        const initialCalories = initialEntry.fogyasztottMakrok.kaloria;

        const updateRes = await request(app).put(`/api/recipes/${recipeRes.body.id}`).send({
            nev: 'Snapshot védelem API-teszt módosítva',
            alap_adagszam: 1,
            hozzavalok: [
                { ingredient_id: '01123', mennyiseg_grammban: 100 },
                { ingredient_id: '01001', mennyiseg_grammban: 50 }
            ]
        });
        expect(updateRes.status).toBe(200);

        const updatedRecipeRes = await request(app).get(`/api/recipes/${recipeRes.body.id}`);
        expect(updatedRecipeRes.body.tapertek.osszesen.kaloria).not.toBe(initialCalories);
        expect(updatedRecipeRes.body.tapertek.osszesen.kaloria).toBe(501.5);

        const afterUpdateRes = await request(app).get(`/api/diary?date=${date}`);
        const entryAfterUpdate = afterUpdateRes.body.bejegyzesek[0];
        expect(entryAfterUpdate.fogyasztottMakrok.kaloria).toBe(initialCalories);
        expect(entryAfterUpdate.recipe_name).toBe('Snapshot védelem API-teszt');

        const deleteRes = await request(app).delete(`/api/recipes/${recipeRes.body.id}`);
        expect(deleteRes.status).toBe(200);

        const afterDeleteRes = await request(app).get(`/api/diary?date=${date}`);
        expect(afterDeleteRes.body.bejegyzesek).toHaveLength(1);
        const entryAfterDelete = afterDeleteRes.body.bejegyzesek[0];
        expect(entryAfterDelete.recipe_id).toBeNull();
        expect(entryAfterDelete.recipe_name).toBe('Snapshot védelem API-teszt');
        expect(entryAfterDelete.fogyasztottMakrok).toEqual(initialEntry.fogyasztottMakrok);
        expect(entryAfterDelete.ismertFogyasztott).toEqual(initialEntry.ismertFogyasztott);
    });
});