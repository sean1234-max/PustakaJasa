import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import Nav from '../components/Nav';
import { plakPicturesPng } from '../components/PlakPreview';
import { orderListPng } from '../utils/orderListPng';
import { claimNextOrder, fetchRecentGenerated, fetchWaitingPictures, finishPicture, failPicture } from '../lib/agentDeskApi';
import { formatDateTime } from '../data/catalog';

// The Agent Desk (Sean, 2026-12-16): a Production login kept open in Chrome on Sean's Mac, beside the AI File
// helper. It draws the pictures the Telegram agent asks for (the plaque sample, a school's orders) and — when
// Auto-Generate is on — opens each order that has just reached Typing and runs Generate AI File on it
// (ProductionOrderDetail ?autogen=1), once per order; the order page comes back here when it is done.
const PICTURE_POLL_MS = 4000;
const ORDER_POLL_MS = 60 * 1000;
const AUTO_KEY = 'agentDesk.autoGenerate';

async function drawJob(job) {
  if (job.kind === 'sample') {
    const blob = await plakPicturesPng(job.payload.pictures || [], job.payload.title || '');
    if (!blob) throw new Error('Plak Preview could not load its templates');
    return [blob];
  }
  return [await orderListPng(job.payload)];
}

export default function ProductionAgentDesk() {
  const navigate = useNavigate();
  const [auto, setAuto] = useState(() => localStorage.getItem(AUTO_KEY) === '1');
  const [recent, setRecent] = useState([]);
  const [log, setLog] = useState([]);
  const drawing = useRef(false);
  const note = useCallback((text) => setLog((l) => [`${new Date().toLocaleTimeString('en-GB', { timeZone: 'Asia/Kuala_Lumpur' })} ${text}`, ...l].slice(0, 30)), []);

  useEffect(() => { fetchRecentGenerated().then(setRecent).catch((err) => console.error('Agent Desk: recent list failed:', err)); }, []);

  // the bot's pictures
  useEffect(() => {
    const timer = setInterval(async () => {
      if (drawing.current) return;
      drawing.current = true;
      try {
        for (const job of await fetchWaitingPictures()) {
          try {
            await finishPicture(job, await drawJob(job));
            note(`🖼 ${job.kind} picture sent (${job.payload?.title || ''})`);
          } catch (err) {
            console.error('Agent Desk: picture failed:', err);
            await failPicture(job, err.message || String(err)).catch(() => {});
            note(`⚠ ${job.kind} picture failed: ${err.message || err}`);
          }
        }
      } catch (err) {
        console.error('Agent Desk: picture check failed:', err);
      } finally {
        drawing.current = false;
      }
    }, PICTURE_POLL_MS);
    return () => clearInterval(timer);
  }, [note]);

  // the next order in Typing: off to its page to Generate
  useEffect(() => {
    if (!auto) return undefined;
    const check = async () => {
      if (drawing.current) return;
      try {
        const id = await claimNextOrder();
        if (id) navigate(`/production/orders/${encodeURIComponent(id)}?autogen=1`);
      } catch (err) {
        console.error('Agent Desk: order check failed:', err);
        note(`⚠ order check failed: ${err.message || err}`);
      }
    };
    check();
    const timer = setInterval(check, ORDER_POLL_MS);
    return () => clearInterval(timer);
  }, [auto, navigate, note]);

  const toggle = (on) => { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); setAuto(on); };

  return (
    <div className="screen-wrap">
      <Nav />
      <div className="card elev-md">
        <div className="card-kicker">Telegram agent</div>
        <div className="card-title">Agent Desk</div>
        <p className="hint-text">Keep this page open on this Mac (with the AI File helper running). It draws the sample and order pictures the Telegram agent sends salesmen.</p>
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', margin: 'var(--space-3) 0', fontWeight: 600 }}>
          <input type="checkbox" checked={auto} onChange={(e) => toggle(e.target.checked)} />
          Auto-Generate AI files — each order that reaches Typing, once
        </label>
        <h3 style={{ margin: 'var(--space-3) 0 var(--space-2)' }}>Just now</h3>
        {log.length ? log.map((l) => <div key={l} className="dim" style={{ fontSize: 13 }}>{l}</div>) : <p className="hint-text">Nothing yet.</p>}
        <h3 style={{ margin: 'var(--space-4) 0 var(--space-2)' }}>AI files</h3>
        <table className="table">
          <thead><tr><th>Order</th><th>School</th><th>When</th><th>Note</th></tr></thead>
          <tbody>
            {recent.map((o) => (
              <tr key={o.id}>
                <td><Link to={`/production/orders/${encodeURIComponent(o.id)}`}>{o.id}</Link></td>
                <td>{o.sekolah}</td>
                <td>{o.ai_generated_at ? formatDateTime(o.ai_generated_at) : '…'}</td>
                <td>{o.ai_generated_note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
