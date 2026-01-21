import { env } from './config/env';
import { connectMongo } from './config/mongo';
import { FormsService } from './services/forms.service';
import { createApp } from './app';

async function bootstrap() {
  const { forms } = await connectMongo();
  const svc = new FormsService(forms);

  const app = createApp(svc);

  app.listen(env.port, () => {
    console.log(`Server running on http://localhost:${env.port}`);
  });
}

bootstrap().catch((err) => {
  console.error('Fatal startup error:', err);
  process.exit(1);
});
