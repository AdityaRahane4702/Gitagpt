const mongoose = require('mongoose');

const verseSchema = new mongoose.Schema({
  book: { 
    type: String, 
    required: true,
    enum: ['Gita', 'Quran', 'Bible', 'Other']
  },
  chapter: { type: Number },
  chapterTitle: { type: String },
  verseNumber: { type: Number },
  text: { type: String, required: true }, // The original text or primary translation
  translation: { type: String }, // Additional translation or meaning
  
  // Vector array for Semantic Search (RAG)
  // Usually 768 dimensions for Gemini embeddings
  embedding: { 
    type: [Number], 
    required: false 
  }
}, { timestamps: true });

module.exports = mongoose.model('Verse', verseSchema);
