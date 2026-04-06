require('dotenv').config();
const mongoose = require('mongoose');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Verse = require('./models/Verse');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CHAPTERS = {
    1: 47, 2: 72, 3: 43, 4: 42, 5: 29, 6: 47,
    7: 30, 8: 28, 9: 34, 10: 42, 11: 55, 12: 20,
    13: 35, 14: 27, 15: 20, 16: 24, 17: 28, 18: 78
};

async function generateEmbedding(text) {
    const model = genAI.getGenerativeModel({ model: "gemini-embedding-001" });
    const result = await model.embedContent({ content: { parts: [{ text }] } });
    return result.embedding.values;
}

async function ingestFullGita() {
    await mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/wisdomai');
    console.log('Connected to DB. Starting Full Bhagavad Gita Ingestion...');

    // We loop chapter by chapter, verse by verse.
    let totalSaved = 0;
    for (let chapter = 1; chapter <= 18; chapter++) {
        const totalVerses = CHAPTERS[chapter];
        for (let verse = 1; verse <= totalVerses; verse++) {

            try {
                // Fetch from the excellent open source Github dataset API
                const response = await fetch(`https://vedicscriptures.github.io/slok/${chapter}/${verse}/`);
                if (!response.ok) {
                    console.log(`[Error] Chapter ${chapter} Verse ${verse}: API Response ${response.status}`);
                    continue;
                }

                const data = await response.json();
                const sloka = data.slok.replace(/\n/g, ' ');
                // Grab a translation (fallback logically through authors)
                const translation = data.siva?.et || data.purohit?.et || data.adi?.et || "Translation not available";

                // Create the deep embedding
                const contentToEmbed = `Book: Gita, Chapter: ${chapter}, Verse: ${verse}, Sanskrit: ${sloka}, Translation: ${translation}`;
                const embeddingArray = await generateEmbedding(contentToEmbed);

                // Delete any existing exact match first to prevent duplicates if restarting
                await Verse.deleteOne({ book: 'Gita', chapter: chapter, verseNumber: verse });

                const newVerse = new Verse({
                    book: 'Gita',
                    chapter: chapter,
                    verseNumber: verse,
                    text: sloka,
                    translation: translation,
                    embedding: embeddingArray
                });

                await newVerse.save();
                totalSaved++;
                console.log(`[Success] Saved Bhagavad Gita Ch ${chapter} V ${verse}. (Total: ${totalSaved})`);

            } catch (err) {
                console.error(`[Fatal] Failed on Ch ${chapter} V ${verse}:`, err.message);
                if (err.status === 429) {
                    console.log("-> Google Rate Limit Hit. Sleeping for 20 seconds...");
                    await sleep(20000);
                    verse--; // retry this verse
                }
            }

            // 4-second delay to guarantee we stay under the 15 requests/minute Gemini Free Tier limit!
            await sleep(4000);
        }
    }

    console.log('COMPLETE! Entire Bhagavad Gita has been successfully ingested into Vector Search.');
    mongoose.connection.close();
    process.exit(0);
}

ingestFullGita();
