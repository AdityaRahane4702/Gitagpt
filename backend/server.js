require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { GoogleGenAI } = require('@google/genai');
const Verse = require('./models/Verse');

const app = express();
app.use(express.json());
app.use(cors());

mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/wisdomai')
  .then(() => console.log('Connected to MongoDB'))
  .catch((err) => console.error('MongoDB connection error:', err));

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0.0, normA = 0.0, normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

async function withRetry(fn, retries = 3, delayMs = 2000) {
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      const msg = err?.message || JSON.stringify(err) || '';
      const is503 = msg.includes('503') || err?.status === 503;
      const is429 = msg.includes('429') || msg.includes('quota') || err?.status === 429;
      console.warn(`Attempt ${attempt} error: ${msg.slice(0, 200)}`);
      if ((is503 || is429) && attempt < retries) {
        console.warn(`Retrying in ${delayMs * attempt}ms...`);
        await new Promise((r) => setTimeout(r, delayMs * attempt));
      } else {
        throw err;
      }
    }
  }
}

app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body;
    if (!message || !message.trim()) {
      return res.status(400).json({ reply: "Please send a question for me to answer." });
    }

    // Step 1: Embed the user query
    let bestVerse = null;
    try {
      console.log('🔍 Generating embedding...');
      const embedResult = await withRetry(() =>
        ai.models.embedContent({
          model: 'gemini-embedding-001',
          contents: message,
        })
      );
      const userVector = embedResult.embeddings[0].values;
      console.log(`✅ Embedding OK (${userVector.length} dims)`);

      // Step 2: Find best matching verse by cosine similarity
      const allVerses = await Verse.find({ book: 'Gita' });
      for (const v of allVerses) {
        if (v.embedding && v.embedding.length > 0) {
          const score = cosineSimilarity(userVector, v.embedding);
          if (!bestVerse || score > bestVerse._score) {
            bestVerse = { ...v.toObject(), _score: score };
          }
        }
      }
      if (bestVerse) console.log(`✅ Best verse: Ch${bestVerse.chapter}:${bestVerse.verseNumber} (score: ${bestVerse._score?.toFixed(3)})`);

    } catch (embErr) {
      console.warn('⚠️  Embedding failed, using keyword fallback:', embErr.message);
      const keywords = message.toLowerCase().split(' ').filter(w => w.length > 3);
      for (const kw of keywords) {
        const found = await Verse.findOne({ book: 'Gita', $or: [{ translation: new RegExp(kw, 'i') }, { text: new RegExp(kw, 'i') }] });
        if (found) { bestVerse = found.toObject(); break; }
      }
      if (!bestVerse) {
        const count = await Verse.countDocuments({ book: 'Gita' });
        const v = await Verse.findOne({ book: 'Gita' }).skip(Math.floor(Math.random() * count));
        if (v) bestVerse = v.toObject();
      }
      console.log(bestVerse ? `✅ Fallback verse: Ch${bestVerse.chapter}:${bestVerse.verseNumber}` : '❌ No verse found');
    }

    // Step 3: Build context
    const contextStr = bestVerse
      ? `Here is the most relevant verse found in the Bhagavad Gita:\n\nChapter ${bestVerse.chapter}, Verse ${bestVerse.verseNumber}: "${bestVerse.translation}" (Original text: ${bestVerse.text})\n`
      : "Answer based on general Bhagavad Gita wisdom.\n";

    // Step 4: Generate response
    const prompt = `You are Gita GPT, a profound spiritual guide specializing in the Bhagavad Gita. 
The user has asked: "${message}"

${contextStr}

Format your response perfectly. 
Start your response with "**From the Bhagavad Gita:**" followed immediately by the exact Chapter, Verse number, and the exact translated words provided in the context. 
Then, drop down a few lines and provide a beautiful, deeply comforting spiritual explanation answering the user's question. 
Write in very simple, everyday words — no heavy philosophical jargon. A beginner should easily understand how it applies to their life today.
Do not hallucinate any verses outside of the context. Maintain a very warm, peaceful tone.`;

    // Step 4: Generate response — try primary model, then dynamically discover other available models if overloaded
    const preferredModels = ['gemini-3.8-flash'];
    let modelsToTry = [...preferredModels];
    let finalReply = null;
    let lastError = null;

    const tryModel = async (modelName) => {
      console.log(`🤖 Trying ${modelName}...`);
      const chatResponse = await withRetry(() =>
        ai.models.generateContent({
          model: modelName,
          contents: prompt,
        }), 2, 2500
      );
      return chatResponse.text;
    };

    for (const modelName of modelsToTry) {
      try {
        finalReply = await tryModel(modelName);
        console.log(`✅ Response from ${modelName}`);
        break;
      } catch (modelErr) {
        lastError = modelErr;
        console.warn(`❌ ${modelName} failed: ${(modelErr?.message || '').slice(0, 180)}`);
      }
    }

    // If primary model failed, query ListModels for other usable Gemini text models on this API key
    if (!finalReply) {
      try {
        console.log('🔎 Checking available fallback models via ListModels...');
        const pager = await ai.models.list();
        const discovered = [];
        for await (const m of pager) {
          const shortName = (m.name || '').replace(/^models\//, '');
          const actions = m.supportedActions || [];
          const isChatCandidate =
            shortName.startsWith('gemini-') &&
            !preferredModels.includes(shortName) &&
            !/(embedding|imagen|veo|tts|audio|live|robotics|computer-use|deep-research)/i.test(shortName) &&
            (actions.length === 0 || actions.includes('generateContent'));
          if (isChatCandidate) discovered.push(shortName);
        }

        // Prefer flash models first, then pro/others
        discovered.sort((a, b) => {
          const aFlash = a.includes('flash') ? 0 : 1;
          const bFlash = b.includes('flash') ? 0 : 1;
          return aFlash - bFlash || b.localeCompare(a);
        });

        console.log('📋 Fallback candidates:', discovered.slice(0, 5));
        for (const modelName of discovered.slice(0, 4)) {
          try {
            finalReply = await tryModel(modelName);
            console.log(`✅ Response from fallback ${modelName}`);
            break;
          } catch (modelErr) {
            lastError = modelErr;
            console.warn(`❌ ${modelName} failed: ${(modelErr?.message || '').slice(0, 180)}`);
          }
        }
      } catch (listErr) {
        console.warn('⚠️ Could not list fallback models:', listErr?.message || listErr);
      }
    }

    if (!finalReply) {
      throw lastError || new Error('503 All models unavailable. Please try again shortly.');
    }

    res.json({ reply: finalReply });

  } catch (error) {
    const msg = error?.message || '';
    console.error('Backend Chat Error:', msg);
    if (msg.includes('429') || msg.includes('quota') || error?.status === 429) {
      return res.status(429).json({ reply: "I am receiving too many requests right now. Please wait a moment and try again." });
    }
    if (msg.includes('503') || msg.includes('UNAVAILABLE') || error?.status === 503) {
      return res.status(503).json({ reply: "The AI service is currently experiencing high demand (503). Please try again in a few moments." });
    }
    res.status(500).json({ reply: "I am having trouble connecting to the Wisdom database. Please try again later." });
  }
});

app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => console.log(`Server running on port ${PORT}`));
