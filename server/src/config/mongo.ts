import { MongoClient, Collection } from 'mongodb';
import { env } from './env';
import type { FormDoc } from '../types/form.types';

let client: MongoClient | null = null;

export async function connectMongo() {
  client = new MongoClient(env.mongoUrl);
  await client.connect();
  const db = client.db(env.dbName);
  const forms = db.collection<FormDoc>('forms');
  return { db, forms };
}

export async function closeMongo() {
  await client?.close();
}
