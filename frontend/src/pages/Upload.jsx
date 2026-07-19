import { useRef, useState } from 'react';
import { useParse } from '../ParseContext';

export default function Upload() {
  const fileInputRef = useRef();
  const { isParsing, startParse } = useParse();
  const [fileError, setFileError] = useState(null);

  async function handleFile(file) {
    if (!file) return;
    const isPdf = file.type === 'application/pdf' || file.name?.toLowerCase().endsWith('.pdf');
    if (!isPdf) {
      setFileError(`"${file.name}" isn't a PDF. Download your AT&T bill as a PDF and try again.`);
      return;
    }
    setFileError(null);
    startParse(file);
  }

  function onDrop(e) {
    e.preventDefault();
    handleFile(e.dataTransfer.files[0]);
  }

  return (
    <div className="page">
      <div className="page-header">
        <h1>Upload Bill</h1>
      </div>

      {fileError && (
        <div className="alert alert-error" style={{ marginBottom: 16 }}>⚠ {fileError}</div>
      )}

      {isParsing ? (
        <div className="card loading-card">
          <div className="spinner" />
          <p className="loading-text">Analyzing your bill with AI…</p>
          <p className="loading-sub">This runs in the background — you can navigate away</p>
        </div>
      ) : (
        <div
          className="drop-zone"
          onDragOver={e => { e.preventDefault(); }}
          onDrop={onDrop}
          onClick={() => fileInputRef.current.click()}
        >
          <div className="drop-icon">📄</div>
          <p className="drop-title">Drop your AT&T PDF bill here</p>
          <p className="drop-sub">or click to browse files</p>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf"
            style={{ display: 'none' }}
            onChange={e => handleFile(e.target.files[0])}
          />
        </div>
      )}

      <div className="card info-card">
        <h3>How it works</h3>
        <ol className="steps">
          <li>Log in to att.com → My AT&T → Billing → View / download your bill as PDF</li>
          <li>Drop the PDF here — Claude AI reads and splits charges per line</li>
          <li>Review the extracted data and correct any mistakes</li>
          <li>Save to build your monthly history and trend charts</li>
        </ol>
      </div>
    </div>
  );
}
