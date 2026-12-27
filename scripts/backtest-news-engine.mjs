#!/usr/bin/env node
// Historical backtest for the deterministic Kalavad News Decision Engine.
// Evaluates historical Supabase posts/stories JSON (passed via --file=path.json or fetched from Supabase REST).
import fs from 'fs';
import { evaluateNewsCandidate } from '../lib/news-engine.mjs';

const fileArg = process.argv.find((a) => a.startsWith('--file='));

async function loadRows() {
  if (fileArg) {
    return JSON.parse(fs.readFileSync(fileArg.slice('--file='.length), 'utf8'));
  }
  const url = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (!url || !key) {
    throw new Error('Provide --file=path.json or set SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY');
  }
  const res = await fetch(`${url}/rest/v1/posts?select=id,status,headline,summary,stories(publisher,link,body,excerpt,kalavad,published_at)&order=id.desc&limit=400`, {
    headers: { apikey: key, authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`Supabase HTTP ${res.status}`);
  const rows = await res.json();
  return rows.map((r) => ({ ...r, ...(r.stories || {}) }));
}

export function runBacktest(rows) {
  let tp = 0, tn = 0, fp = 0, fn = 0;
  const hardFailCounts = {};
  const details = [];

  for (const r of rows) {
    // Ground truth for Kalavad automated news:
    // Positive = non-rejected Kalavad taluka story with a real publisher & body (excluding known bad drafts like district roundups or video stubs)
    const expectedPositive = Boolean(r.expected_positive);
    const dec = evaluateNewsCandidate({
      title: r.headline || r.title || '',
      summary: r.summary || r.excerpt || '',
      body: r.body || r.excerpt || '',
      publisher: r.publisher || '',
      link: r.link || '',
      publishedAt: r.published_at || null,
    }, { skipRecencyCheck: true });

    if (dec.hardFailReason) {
      hardFailCounts[dec.hardFailReason] = (hardFailCounts[dec.hardFailReason] || 0) + 1;
    }

    if (expectedPositive && dec.isNews) tp++;
    else if (!expectedPositive && !dec.isNews) tn++;
    else if (!expectedPositive && dec.isNews) {
      fp++;
      details.push({ kind: 'FP', id: r.id, score: dec.score, headline: String(r.headline || '').slice(0, 70), reasons: dec.reasons });
    } else {
      fn++;
      details.push({ kind: 'FN', id: r.id, score: dec.score, hardFail: dec.hardFailReason, headline: String(r.headline || '').slice(0, 70), reasons: dec.reasons });
    }
  }

  const total = tp + tn + fp + fn;
  const accuracy = total ? +((tp + tn) / total * 100).toFixed(1) : 0;
  const precision = (tp + fp) ? +(tp / (tp + fp) * 100).toFixed(1) : 100;
  const recall = (tp + fn) ? +(tp / (tp + fn) * 100).toFixed(1) : 100;
  return { total, tp, tn, fp, fn, accuracy, precision, recall, hardFailCounts, mismatches: details };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  loadRows().then((rows) => {
    console.log(JSON.stringify(runBacktest(rows), null, 2));
  }).catch((e) => {
    console.error(e.message || e);
    process.exit(1);
  });
}
