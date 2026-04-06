require('dotenv').config();
const express = require('express');
const mongoose = require('mongoose');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const Verse = require('./models/Verse');

const app = express();
app.use(express.json());
app.use(cors());

mongoose.connect(process.env.MONGO_URI || 'mongodb://localhost:27017/wisdomai')
  .then(() => console.log('Connected to MongoDB'))
  .catch((err) => console.error('MongoDB connection error:', err));

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Helper function to calculate Cosine Similarity
function cosineSimilarity(vecA, vecB) {
  let dotProduct = 0.0;
  let normA = 0.0;
  let normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB));
}

app.post('/api/chat', async (req, res) => {
  try {
    const { message } = req.body;
    
    // 1. Generate embedding for the user's question
    const embeddingModel = genAI.getGenerativeModel({ model: "gemini-embedding-001" });
    const embedResult = await embeddingModel.embedContent(message);
    const userVector = embedResult.embedding.values;

    // 2. Fetch all verses exclusively from the Gita
    const allVerses = await Verse.find({ book: 'Gita' });
    
    // 3. Find the most relevant verse by calculating Cosine Similarity
    const scoredVerses = allVerses.map(v => ({
      ...v.toObject(),
      score: cosineSimilarity(userVector, v.embedding || [])
    }));

    // Get the absolute best Gita verse
    let bestVerse = null;
    scoredVerses.forEach(v => {
      if (v.embedding && v.embedding.length > 0) {
        if (!bestVerse || v.score > bestVerse.score) {
          bestVerse = v;
        }
      }
    });

    // 4. Build prompt context for the LLM
    let contextStr = "Here is the most relevant verse found in the Bhagavad Gita:\n\n";
    if (bestVerse) {
      contextStr += `Chapter ${bestVerse.chapter}, Verse ${bestVerse.verseNumber}: "${bestVerse.translation}" (Original text: ${bestVerse.text})\n`;
    }

    // 5. Send to Gemini for synthesis
    const chatModel = genAI.getGenerativeModel({ model: "gemini-flash-latest" });
    const prompt = `
You are Gita GPT, a profound spiritual guide specializing in the Bhagavad Gita. 
The user has asked: "${message}"

${contextStr}

Format your response perfectly. 
Start your response with "**From the Bhagavad Gita:**" followed immediately by the exact Chapter, Verse number, and the exact translated words provided in the context. 
Then, drop down a few lines and provide a beautiful, deeply comforting spiritual explanation answering the user's question. 
It is absolutely critical that you write your explanation in very simple, everyday words. Avoid heavy philosophical jargon. Explain it so clearly and practically that a beginner can easily understand how it applies to their life today.

Do not hallucinate any verses or chapters outside of the context. Maintain a very warm, peaceful tone.
`;

    const chatResponse = await chatModel.generateContent(prompt);
    const finalReply = chatResponse.response.text();

    res.json({ reply: finalReply });
  } catch (error) {
    if (error.status === 429) {
      console.error("RATE LIMIT EXCEEDED", error.message);
      return res.status(429).json({ reply: "I am receiving too many requests right now. Please wait a moment and try again." });
    }
    console.error("Backend Chat Error:", error);
    res.status(500).json({ reply: "I am having trouble connecting to the Wisdom database. Please try again later." });
  }
});

const PORT = process.env.PORT || 5001;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
