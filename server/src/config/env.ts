export const env = {
  port: Number(process.env.PORT ?? 3000),
  mongoUrl: process.env.MONGO_URL ?? "mongodb://127.0.0.1:27017",
  dbName: process.env.MONGO_DB ?? "autosave_demo"
};
