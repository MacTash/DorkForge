/**
 * LiveQueryPreview - Real-time query compilation display
 * Shows users exactly what their query will look like
 */

import { useMemo, useState } from 'react';
import type { RootNode } from '../lib/ast';
import { DorkCompiler } from '../lib/compiler';

interface LiveQueryPreviewProps {
  ast: RootNode;
  engine: 'google' | 'bing' | 'duckduckgo';
}

export function LiveQueryPreview({ ast, engine }: LiveQueryPreviewProps) {
  const [copied, setCopied] = useState(false);

  const compiler = useMemo(() =>
    new DorkCompiler({ engine, canonicalOrdering: true }),
    [engine]
  );

  const compiled = useMemo(() => compiler.compile(ast), [compiler, ast]);

  const handleCopy = async () => {
    if (!compiled.query) return;
    await navigator.clipboard.writeText(compiled.query);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const engineLabel = engine === 'duckduckgo'
    ? 'DuckDuckGo'
    : engine.charAt(0).toUpperCase() + engine.slice(1);

  return (
    <div className="live-preview-panel">
      <div className="preview-header">
        <h3 className="preview-title">
          <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
            <path strokeLinecap="round" strokeLinejoin="round" d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
          </svg>
          <span>Your Search Query</span>
        </h3>
        <div className="engine-badge">
          Target Engine: <strong>{engine.toUpperCase()}</strong>
        </div>
      </div>

      {ast.children.length === 0 ? (
        <div className="preview-empty">
          <p>Your query will appear here as you build it.</p>
          <p>Start by adding keywords, file types, or sites to search.</p>
        </div>
      ) : (
        <div className="preview-content">
          {/* Query Display */}
          <div className="query-display">
            <code className="query-text">
              {compiled.query || 'Building query...'}
            </code>
          </div>

          {/* Action Buttons */}
          <div className="preview-actions">
            <button
              type="button"
              onClick={handleCopy}
              className={`btn-copy ${copied ? 'copied' : ''}`}
              title="Copy to clipboard"
            >
              <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                {copied ? (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                ) : (
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                )}
              </svg>
              <span>{copied ? 'Copied' : 'Copy Query'}</span>
            </button>

            <a
              href={compiled.searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-search"
            >
              <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
              </svg>
              <span>Search on {engineLabel}</span>
            </a>
          </div>

          {/* Query Stats */}
          <div className="query-stats">
            <span className="stat-item">
              {compiled.query.split(' ').filter(Boolean).length} terms
            </span>
            <span className="stat-item">
              {compiled.query.length} characters
            </span>
            {compiled.warnings.length > 0 && (
              <span className="stat-warning">
                {compiled.warnings.length} warning(s)
              </span>
            )}
          </div>

          {/* Warnings */}
          {compiled.warnings.length > 0 && (
            <div className="query-warnings">
              {compiled.warnings.map((warning, index) => (
                <div key={index} className="warning-item">
                  <svg width="16" height="16" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
                  </svg>
                  <span>{warning}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
