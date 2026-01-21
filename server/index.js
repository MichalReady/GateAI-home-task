import express from 'express';
import { MongoClient, ObjectId } from 'mongodb';

const app = express();
app.use(express.json());

let mongoStatus = 'disconnected';

(async () => {
  try {
    const client = new MongoClient('mongodb://127.0.0.1:27017');
    await client.connect();

    const db = client.db('autosave_demo');
    //forms = db.collection('forms');
    mongoStatus = 'connected';

    console.log('✅ Mongo connected');
  } catch (e) {
    mongoStatus = 'error';
    console.error('❌ Mongo connection error:', e.message);
  }
})();

// ✅ health תמיד עובד
app.get('/health', (req, res) => {
  res.json({ ok: true, mongo: mongoStatus });
});

// 🔹 חיבור Mongo
const client = new MongoClient('mongodb://127.0.0.1:27017');
await client.connect();

// 🔹 DB + Collection (זה החלק שהיה חסר)
const db = client.db('autosave_demo');
const forms = db.collection('forms');

// ===== ROUTES =====

app.post('/api/forms', async (req, res) => {
  const doc = {
    rev: 1,
    form: {
      patientFullName: '',
      patientId: '',
      dateOfBirth: '',
      contactName: '',
      contactPhone: ''
    },
    files: [],
    meta: {
      createdAt: new Date(),
      updatedAt: new Date()
    }
  };

  const r = await forms.insertOne(doc);
  res.json({ _id: r.insertedId, ...doc });
});

app.get('/api/forms/:id', async (req, res) => {
  const doc = await forms.findOne({ _id: new ObjectId(req.params.id) });
  if (!doc) return res.status(404).end();
  res.json(doc);
});

app.listen(3000, () => {
  console.log('Server running on http://localhost:3000');
});
