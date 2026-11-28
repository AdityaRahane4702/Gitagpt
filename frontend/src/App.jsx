import React, { useState, useEffect, useRef } from 'react';
import { Send, BookOpen, User, Bot, Sparkles, Trash2, History, Square } from 'lucide-react';

function App() {
  const [input, setInput] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const defaultMessage = { role: 'ai', content: 'Namaste. I am Gita GPT, here to guide you through the timeless wisdom of the Bhagavad Gita. What seeks peace or clarity within your mind today?' };
  const [messages, setMessages] = useState(() => {
    const saved = localStorage.getItem('gitaGptHistory');
    return saved ? JSON.parse(saved) : [defaultMessage];
  });
  const messagesEndRef = useRef(null);
  const abortControllerRef = useRef(null);

  useEffect(() => {
    localStorage.setItem('gitaGptHistory', JSON.stringify(messages));
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const handleSend = async (e) => {
    e.preventDefault();
    if (!input.trim() || isLoading) return;

    abortControllerRef.current = new AbortController();
    const signal = abortControllerRef.current.signal;

    const userMessage = { role: 'user', content: input };
    setMessages((prev) => [...prev, userMessage]);

    const messageToSend = input;
    setInput('');

    setIsLoading(true);
    try {
      const response = await fetch('http://localhost:5001/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message: messageToSend }),
        signal: signal
      });
      const data = await response.json();

      if (!response.ok) {
        // Use the reply from server if available, otherwise use a fallback
        const serverMsg = data?.reply;
        if (response.status === 429) {
          setMessages((prev) => [...prev, {
            role: 'ai',
            content: serverMsg || "I am receiving too many requests right now. Please wait a moment and try again. 🙏"
          }]);
        } else if (response.status === 503) {
          setMessages((prev) => [...prev, {
            role: 'ai',
            content: serverMsg || "The wisdom service is temporarily unavailable. Please try again in a few seconds. 🙏"
          }]);
        } else {
          setMessages((prev) => [...prev, {
            role: 'ai',
            content: serverMsg || "I am having trouble connecting to the Wisdom database. Please try again later."
          }]);
        }
        return;
      }

      setMessages((prev) => [...prev, {
        role: 'ai',
        content: data.reply || "I am currently meditating and cannot respond. (Backend error)"
      }]);
    } catch (error) {
      if (error.name === 'AbortError') {
        setMessages((prev) => [...prev, {
          role: 'ai',
          content: "Seeking wisdom has been stopped."
        }]);
      } else {
        console.error("Frontend fetch error:", error);
        setMessages((prev) => [...prev, {
          role: 'ai',
          content: "I am having trouble connecting to the Wisdom database right now. Please ensure the backend server is running and try again."
        }]);
      }
    } finally {
      setIsLoading(false);
      abortControllerRef.current = null;
    }
  };

  const handleStop = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }
  };

  return (
    <div className="min-h-screen bg-[#faf9f6] flex flex-col items-center justify-center p-4 sm:p-8 font-sans text-slate-800">

      <div className="w-full max-w-3xl flex items-center justify-between mb-8">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-amber-500 rounded-full flex items-center justify-center text-white shadow-lg">
            <BookOpen size={20} />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-800">Gita GPT</h1>
        </div>
        <div className="flex gap-2">
          <button 
            onClick={() => setShowHistory(!showHistory)}
            title="View History"
            className={`text-sm font-medium ${showHistory ? 'text-amber-600 bg-amber-50' : 'text-slate-500 hover:text-amber-600 bg-white'} px-3 py-2 rounded-full shadow-sm border border-slate-100 flex items-center justify-center transition-colors cursor-pointer`}
          >
            <History size={16} />
          </button>
          <button 
            onClick={() => setMessages([defaultMessage])}
            title="Clear History"
            className="text-sm font-medium text-slate-500 hover:text-red-500 bg-white px-3 py-2 rounded-full shadow-sm border border-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <Trash2 size={16} />
          </button>
          <div className="text-sm font-medium text-slate-500 bg-white px-4 py-2 rounded-full shadow-sm border border-slate-100 flex items-center gap-2">
            <Sparkles size={16} className="text-amber-500" />
            Bhagavad Gita
          </div>
        </div>
      </div>

      <div className="w-full max-w-3xl flex-1 bg-white rounded-3xl shadow-xl shadow-slate-200/50 border border-slate-100 overflow-hidden flex flex-col h-[70vh] max-h-[800px]">

        {showHistory ? (
          <div className="flex-1 overflow-y-auto p-6 space-y-4">
            <h2 className="text-lg font-bold text-slate-700 mb-4 flex items-center gap-2">
              <History size={20} className="text-amber-500"/> Past Reflections
            </h2>
            {messages.filter(m => m.role === 'user').length === 0 ? (
              <p className="text-slate-500 text-sm italic">No history yet. Ask a question to begin your journey.</p>
            ) : (
              messages.filter(m => m.role === 'user').reverse().map((msg, idx) => (
                <div 
                  key={idx} 
                  onClick={() => {
                    setInput(msg.content);
                    setShowHistory(false);
                  }}
                  className="p-4 bg-slate-50 rounded-xl border border-slate-100 cursor-pointer hover:border-amber-200 hover:shadow-sm transition-all"
                >
                  <p className="text-sm text-slate-700 font-medium">"{msg.content}"</p>
                </div>
              ))
            )}
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-6 space-y-6">
            {messages.map((msg, idx) => (
            <div key={idx} className={`flex gap-4 ${msg.role === 'user' ? 'flex-row-reverse' : ''}`}>

              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${msg.role === 'user' ? 'bg-slate-100 text-slate-600' : 'bg-amber-50 text-amber-600 border border-amber-100'
                }`}>
                {msg.role === 'user' ? <User size={16} /> : <Bot size={16} />}
              </div>

              <div className={`max-w-[80%] rounded-2xl px-5 py-4 ${msg.role === 'user'
                ? 'bg-slate-800 text-white rounded-tr-none'
                : 'bg-slate-50 text-slate-700 rounded-tl-none border border-slate-100'
                }`}>
                {msg.content.split('\n').map((line, i) => {
                  if (line.startsWith('**') && line.endsWith('**')) {
                    return <h3 key={i} className="font-bold text-amber-700 mb-1 mt-3 first:mt-0">{line.replace(/\*\*/g, '')}</h3>;
                  }
                  return <p key={i} className="leading-relaxed mb-2 last:mb-0 min-h-[1rem]">{line}</p>;
                })}
              </div>
            </div>
          ))}

          {isLoading && (
            <div className="flex gap-4">
              <div className="w-8 h-8 rounded-full flex items-center justify-center shrink-0 bg-amber-50 text-amber-600 border border-amber-100">
                <Bot size={16} />
              </div>
              <div className="max-w-[80%] rounded-2xl px-5 py-4 bg-slate-50 text-slate-700 rounded-tl-none border border-slate-100 flex items-center gap-1.5">
                <div className="w-2 h-2 bg-amber-500 rounded-full animate-bounce" style={{ animationDelay: '0ms' }}></div>
                <div className="w-2 h-2 bg-amber-500 rounded-full animate-bounce" style={{ animationDelay: '150ms' }}></div>
                <div className="w-2 h-2 bg-amber-500 rounded-full animate-bounce" style={{ animationDelay: '300ms' }}></div>
                <span className="ml-2 text-sm text-slate-500 font-medium animate-pulse tracking-wide">Seeking wisdom...</span>
              </div>
            </div>
          )}
          <div ref={messagesEndRef} className="h-1" />
        </div>
        )}

        <div className="p-4 bg-white border-t border-slate-50">
          <form onSubmit={handleSend} className="relative flex items-center">
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask for guidance..."
              disabled={isLoading}
              className="w-full bg-slate-50 border border-slate-200 text-slate-800 rounded-full pl-6 pr-14 py-4 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 transition-all shadow-inner disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
            />
            {isLoading ? (
              <button
                type="button"
                onClick={handleStop}
                className="absolute right-2 w-10 h-10 bg-red-500 text-white rounded-full flex items-center justify-center hover:bg-red-600 transition-colors shadow-md"
              >
                <Square fill="currentColor" size={14} className="rounded-sm" />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                className="absolute right-2 w-10 h-10 bg-slate-800 text-white rounded-full flex items-center justify-center hover:bg-slate-700 disabled:opacity-50 disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed transition-colors"
              >
                <Send size={18} className="translate-x-[-1px] translate-y-[1px]" />
              </button>
            )}
          </form>
        </div>
      </div>

      <p className="text-slate-400 text-xs mt-6 text-center">
        Gita GPT synthesizes teachings but is not a substitute for deep personal study of the original texts.
      </p>

    </div>
  );
}

export default App;
