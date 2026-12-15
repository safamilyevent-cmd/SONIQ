const express = require('express');
const http = require('http');
const multer = require('multer');
const WebSocket = require('ws');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const net = require('net');
const QRCode = require('qrcode');

function createServer() {
  return new Promise((resolve, reject) => {
    const app = express();
    const server = http.createServer(app);
    const wss = new WebSocket.Server({ server });
    const root = path.join(process.env.SONIQ_DATA_DIR || path.join(os.homedir(), 'SONIQ'));
    const audioDir = path.join(root, 'audio');
    const dbPath = path.join(root, 'library.json');
    fs.mkdirSync(audioDir, { recursive: true });
    let masterVolume = 85;
    let library = [], folders = ['Отбивки','Конкурсы','Танцы','Выходы','Финалы','Эффекты'], activeIds = [], banks = [];
    try { const saved = JSON.parse(fs.readFileSync(dbPath, 'utf8')); library = Array.isArray(saved) ? saved : (saved.library || []); if (saved.folders) folders = saved.folders; if (Array.isArray(saved.banks)) banks = saved.banks; } catch {}
    const makeBank = (name, index) => ({ id: crypto.randomUUID(), name, pads: Array.from({length:36}, (_, slot) => ({ slot, audioId:null, name:'', color:['#6650a4','#24677a','#8b5636','#356b51','#87466b','#52639a'][index % 6] })) });
    if (!banks.length) banks = folders.map((name, index) => makeBank(name, index));
    banks = banks.map((bank, index) => ({ id:bank.id || crypto.randomUUID(), name:String(bank.name || ('Банк '+(index+1))).slice(0,60), pads:Array.from({length:36},(_,slot)=>({slot,audioId:bank.pads?.[slot]?.audioId || null,name:String(bank.pads?.[slot]?.name || '').slice(0,80),color:/^#[0-9a-f]{6}$/i.test(bank.pads?.[slot]?.color || '') ? bank.pads[slot].color : '#6650a4'})) }));
    const save = () => fs.writeFileSync(dbPath, JSON.stringify({ library, folders, banks }, null, 2));
    const safe = x => ({ id:x.id, name:x.name, folder:x.folder, duration:x.duration, filename:x.filename, size:x.size });
    const broadcast = payload => {
      const data = JSON.stringify(payload);
      for (const client of wss.clients) if (client.readyState === WebSocket.OPEN) client.send(data);
    };
    const upload = multer({
      storage: multer.diskStorage({
        destination: audioDir,
        filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
      }),
      limits: { fileSize: 512 * 1024 * 1024 },
      fileFilter: (req, file, cb) => {
        const ext = /\.(mp3|wav|m4a|aac|flac|ogg|opus)$/i.test(file.originalname);
        cb(null, file.mimetype.startsWith('audio/') || ext);
      }
    });

    app.use(express.json({ limit:'2mb' }));
    app.use(express.static(process.env.SONIQ_UI_DIR || path.join(__dirname, '..', 'public')));
    app.get('/api/info', (req,res) => {
      const addresses = [];
      for (const list of Object.values(os.networkInterfaces())) for (const item of (list || [])) {
        if (item.family === 'IPv4' && !item.internal) addresses.push(item.address);
      }
      res.json({ name:'SONIQ', port:3180, addresses, folders, banks, activeIds, masterVolume, library:library.map(safe) });
    });
    app.get('/api/qr/:ip', async (req,res) => {
      const ip = req.params.ip;
      const localAddresses = [];
      for (const list of Object.values(os.networkInterfaces())) for (const item of (list || [])) {
        if (item.family === 'IPv4' && !item.internal) localAddresses.push(item.address);
      }
      if (net.isIP(ip) !== 4 || !localAddresses.includes(ip)) return res.sendStatus(400);
      try {
        const svg = await QRCode.toString('http://' + ip + ':3180/?remote=1', { type:'svg', errorCorrectionLevel:'M', margin:2, width:280 });
        res.type('image/svg+xml').send(svg);
      } catch (error) { res.status(500).json({error:'QR generation failed'}); }
    });
    app.get('/api/library', (req,res) => res.json(library.map(safe)));
    app.get('/api/banks', (req,res) => res.json(banks));
    app.put('/api/banks', (req,res) => {
      if (!Array.isArray(req.body.banks)) return res.status(400).json({error:'banks must be an array'});
      const seen = new Set();
      const next = req.body.banks.map((bank,index) => {
        const id = String(bank.id || crypto.randomUUID());
        if (seen.has(id)) throw new Error('Duplicate bank id'); seen.add(id);
        const name = String(bank.name || ('Банк '+(index+1))).trim().slice(0,60) || ('Банк '+(index+1));
        const pads = Array.from({length:36},(_,slot) => {
          const p = bank.pads?.[slot] || {};
          const audioId = typeof p.audioId === 'string' && library.some(x => x.id === p.audioId) ? p.audioId : null;
          const color = /^#[0-9a-f]{6}$/i.test(p.color || '') ? p.color : '#6650a4';
          return {slot,audioId,name:String(p.name || '').trim().slice(0,80),color};
        });
        return {id,name,pads};
      });
      banks = next; save(); broadcast({type:'banks',banks}); res.json({banks});
    });
    app.get('/api/audio/:id', (req,res) => {
      const item = library.find(x => x.id === req.params.id);
      if (!item) return res.sendStatus(404);
      const file = path.join(audioDir, item.filename);
      if (!fs.existsSync(file)) return res.sendStatus(404);
      res.sendFile(file);
    });
    app.post('/api/upload', upload.array('audio', 80), (req,res) => {
      const folder = String(req.body.folder || 'Отбивки').slice(0,80);
      const added = (req.files || []).map(file => {
        const item = { id:crypto.randomUUID(), name:path.parse(file.originalname).name, folder, filename:file.filename, duration:0, size:file.size };
        library.push(item);
        return safe(item);
      });
      save(); broadcast({ type:'library', items:library.map(safe) });
      res.json({ added });
    });
    app.post('/api/folders', (req,res) => {
      const folder = String(req.body.name || '').trim().slice(0,80);
      if (!folder) return res.status(400).json({error:'Введите название категории'});
      if (!folders.includes(folder)) folders.push(folder);
      save(); broadcast({ type:'folders', folders });
      res.json({ folder, folders });
    });
    app.post('/api/state', (req,res) => {
      activeIds = Array.isArray(req.body.activeIds) ? req.body.activeIds.filter(id => typeof id === 'string') : [];
      broadcast({ type:'state', activeIds });
      res.json({ ok:true });
    });
    app.patch('/api/library/:id', (req,res) => {
      const item = library.find(x => x.id === req.params.id);
      if (!item) return res.sendStatus(404);
      if (typeof req.body.name === 'string') item.name = req.body.name.trim().slice(0,120) || item.name;
      if (typeof req.body.folder === 'string') item.folder = req.body.folder.slice(0,80);
      save(); broadcast({ type:'library', items:library.map(safe) }); res.json(safe(item));
    });
    app.delete('/api/library/:id', (req,res) => {
      const index = library.findIndex(x => x.id === req.params.id);
      if (index < 0) return res.sendStatus(404);
      const [item] = library.splice(index,1);
      try { fs.unlinkSync(path.join(audioDir,item.filename)); } catch {}
      save(); broadcast({ type:'library', items:library.map(safe) }); res.sendStatus(204);
    });
    app.post('/api/command', (req,res) => {
      const { action, id, value } = req.body || {};
      if (!['play','stop','stopAll','volume','selectFolder'].includes(action)) return res.status(400).json({error:'Unknown action'});
      if (action === 'volume') masterVolume = Math.max(0, Math.min(100, Number(value) || 0));
      broadcast({ type:'command', action, id, value:action === 'volume' ? masterVolume : value });
      res.json({ ok:true });
    });
    wss.on('connection', socket => {
      socket.send(JSON.stringify({ type:'hello', items:library.map(safe) }));
    });
    server.listen(3180, '0.0.0.0', () => resolve({ close:() => { wss.close(); server.close(); } }));
    server.on('error', reject);
  });
}
module.exports = { createServer };
