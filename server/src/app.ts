import 'dotenv/config';
import express from 'express';
import mongoose from 'mongoose';
import { formRouter } from './routes/form.routes';
import { FormModel } from './models/form.model';
import { updateFilePushState } from './services/forms.service';
import cors from 'cors';

async function bootstrap() {
  const app = express();
  app.use(
    cors({
      origin: 'http://localhost:4200',
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization'],
    }),
  );
  app.use(express.json());

  app.use((req, _res, next) => {
    console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
    next();
  });

  app.use((err: any, _req: any, res: any, _next: any) => {
    console.error('UNHANDLED ERROR:', err);
    res.status(500).json({ error: 'InternalServerError' });
  });

  app.use('/forms', formRouter);

  const MONGO_URL = process.env.MONGO_URL;
  if (!MONGO_URL) throw new Error('Missing MONGO_URL env var');

  await mongoose.connect(MONGO_URL);

  const test: any[] = []; // מצטבר לאורך זמן

  setInterval(async () => {
    const forms = await FormModel.find({
      'files.push.state': 'queued',
      'files.push.requested': true,
      'files.storage.status': 'uploaded',
    })
      .lean()
      .exec();

    test.push(forms); 

    console.log('AUTO tick');
    console.log('Found forms:', forms.length);

    for (const form of forms) {
      for (const f of form.files as any[]) {
        if (f?.push?.state !== 'queued' || f?.push?.requested !== true) continue;

        try {
          const afterInProgress = await updateFilePushState({
            formId: String(form._id),
            fileId: String(f._id),
            expectedFileVersion: f.fileVersion,
            nextState: 'in_progress',
          });

          const latestFile = (afterInProgress.files as any[]).find((x) => String(x._id) === String(f._id));
          if (!latestFile) continue;

          const ok = Math.random() > 0.2;

          if (ok) {
            await updateFilePushState({
              formId: String(form._id),
              fileId: String(f._id),
              expectedFileVersion: latestFile.fileVersion,
              nextState: 'succeeded',
            });
          } else {
            await updateFilePushState({
              formId: String(form._id),
              fileId: String(f._id),
              expectedFileVersion: latestFile.fileVersion,
              nextState: 'failed',
              errorMessage: 'Third-party system error',
            });
          }
        } catch {
          // ignore conflicts
        }
      }
    }
  }, 2000);

  const PORT = Number(process.env.PORT ?? 3000);
  app.listen(PORT, () => console.log(`Server on ${PORT}`));
}

bootstrap().catch((err) => {
  console.error(err);
  process.exit(1);
});
