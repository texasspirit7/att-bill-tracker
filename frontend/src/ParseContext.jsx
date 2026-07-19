import { createContext, useContext, useState, useCallback } from 'react';
import { apiFetch } from './utils/apiFetch';

const ParseContext = createContext(null);

export function ParseProvider({ children }) {
  const [isParsing, setIsParsing] = useState(false);
  const [parsedBill, setParsedBill] = useState(null);
  const [parseError, setParseError] = useState(null);

  const startParse = useCallback(async (file) => {
    setIsParsing(true);
    setParsedBill(null);
    setParseError(null);

    const formData = new FormData();
    formData.append('pdf', file);

    try {
      const res = await apiFetch('/api/bills/upload', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || 'Upload failed. Please try again.';
        const detail = data.raw ? `\n\nRaw AI response:\n${data.raw}` : '';
        console.error('[ParseContext] Backend error:', data);
        setParseError(msg + detail);
      } else {
        setParsedBill(data);
      }
    } catch {
      setParseError('Could not reach the backend. Make sure it is running on port 3001.');
    } finally {
      setIsParsing(false);
    }
  }, []);

  const clearBill = useCallback(() => {
    setParsedBill(null);
    setParseError(null);
  }, []);

  return (
    <ParseContext.Provider value={{ isParsing, parsedBill, parseError, startParse, clearBill }}>
      {children}
    </ParseContext.Provider>
  );
}

export function useParse() {
  return useContext(ParseContext);
}
