const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const sharp = require('sharp');
const cors = require('cors');

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT_DIR = path.join(__dirname);
const BANNERS_DIR = path.join(ROOT_DIR, 'Banners');
const BANNERS_DATA_DIR = path.join(ROOT_DIR, 'data');
const BANNERS_DATA_FILE = path.join(BANNERS_DATA_DIR, 'banners.json');

if (!fs.existsSync(BANNERS_DIR)) fs.mkdirSync(BANNERS_DIR, { recursive: true });
if (!fs.existsSync(BANNERS_DATA_DIR)) fs.mkdirSync(BANNERS_DATA_DIR, { recursive: true });
if (!fs.existsSync(BANNERS_DATA_FILE)) fs.writeFileSync(BANNERS_DATA_FILE, JSON.stringify({ banners: {} }, null, 2));

const storage = multer.memoryStorage();
const upload = multer({
  storage,
  limits: { fileSize: 4 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    const allowed = ['image/jpeg', 'image/png', 'image/webp'];
    if (!allowed.includes(file.mimetype)) {
      return cb(new Error('Only JPG, PNG, and WEBP files are allowed'));
    }
    cb(null, true);
  }
});

app.use(cors());
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(ROOT_DIR));
app.use('/Banners', express.static(BANNERS_DIR));

function readData() {
  try {
    return JSON.parse(fs.readFileSync(BANNERS_DATA_FILE, 'utf8'));
  } catch (err) {
    return { banners: {} };
  }
}

function writeData(data) {
  fs.writeFileSync(BANNERS_DATA_FILE, JSON.stringify(data, null, 2));
}

app.get('/api/banners', (req, res) => {
  const data = readData();
  const banners = Object.entries(data.banners || {}).map(([id, banner]) => ({ id, ...banner }));
  banners.sort((a, b) => (b.timestamp || 0) - (a.timestamp || 0));
  res.json(banners);
});

app.post('/api/banners', upload.single('banner'), async (req, res) => {
  try {
    const { title = '', subtitle = '', link = '' } = req.body;
    if (!title.trim()) return res.status(400).json({ error: 'Banner title is required' });
    if (!req.file) return res.status(400).json({ error: 'Banner image is required' });

    const timestamp = Date.now();
    const safeName = path.basename(req.file.originalname).replace(/[^a-zA-Z0-9.-_]/g, '_');
    const ext = path.extname(safeName).toLowerCase() || '.jpg';
    const fileName = `banner_${timestamp}_${Math.random().toString(36).slice(2, 8)}${ext}`;
    const targetPath = path.join(BANNERS_DIR, fileName);

    let pipeline = sharp(req.file.buffer).rotate();
    const metadata = await pipeline.metadata();
    if (metadata.width && metadata.width > 1400) {
      pipeline = pipeline.resize(1400);
    }

    if (req.file.mimetype === 'image/png') {
      await pipeline.png({ compressionLevel: 9, adaptiveFiltering: true }).toFile(targetPath);
    } else if (req.file.mimetype === 'image/webp') {
      await pipeline.webp({ quality: 80 }).toFile(targetPath);
    } else {
      await pipeline.jpeg({ quality: 80 }).toFile(targetPath);
    }

    const data = readData();
    const id = `banner_${timestamp}`;
    data.banners[id] = {
      title: String(title).trim(),
      subtitle: String(subtitle || '').trim(),
      link: String(link || '').trim(),
      imageUrl: `/Banners/${fileName}`,
      enabled: true,
      timestamp,
      createdBy: 'admin'
    };
    writeData(data);

    res.json({ id, ...data.banners[id] });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: error.message || 'Upload failed' });
  }
});

app.patch('/api/banners/:id', (req, res) => {
  const { id } = req.params;
  const { enabled } = req.body;
  const data = readData();
  if (!data.banners[id]) return res.status(404).json({ error: 'Banner not found' });
  data.banners[id].enabled = enabled === true || enabled === 'true';
  writeData(data);
  res.json({ id, ...data.banners[id] });
});

app.delete('/api/banners/:id', (req, res) => {
  const { id } = req.params;
  const data = readData();
  const banner = data.banners[id];
  if (!banner) return res.status(404).json({ error: 'Banner not found' });
  if (banner.imageUrl) {
    const filePath = path.join(ROOT_DIR, banner.imageUrl.replace(/\//g, path.sep));
    if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  }
  delete data.banners[id];
  writeData(data);
  res.json({ success: true });
});

app.listen(PORT, () => {
  console.log(`Banner management server running at http://localhost:${PORT}`);
  console.log(`Serving static files from ${ROOT_DIR}`);
});
