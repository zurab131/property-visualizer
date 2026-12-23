-- AlterTable
ALTER TABLE "asset" ADD COLUMN     "analysis" JSONB,
ADD COLUMN     "analyzedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" TEXT NOT NULL,
    "organizationId" TEXT,
    "kind" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "costUsd" DECIMAL(10,4) NOT NULL,
    "jobId" TEXT,
    "assetId" TEXT,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "style_preset" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "names" JSONB NOT NULL,
    "prompt" TEXT NOT NULL,
    "swatches" TEXT[],
    "position" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "style_preset_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_usage_createdAt_idx" ON "ai_usage"("createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_organizationId_createdAt_idx" ON "ai_usage"("organizationId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "style_preset_key_key" ON "style_preset"("key");

-- Built-in finish styles (editable later in the admin).
INSERT INTO "style_preset" ("id", "key", "names", "prompt", "swatches", "position", "active", "updatedAt") VALUES
  ('style_scandinavian', 'scandinavian', '{"en": "Scandinavian", "ru": "Скандинавский", "ka": "სკანდინავიური"}'::jsonb, 'Scandinavian interior: light oak floor, white matte walls, light wood furniture, linen textiles, soft natural light, a few green plants', ARRAY['#efe9df','#c9a97c','#7d8b74'], 0, true, now()),
  ('style_modern', 'modern', '{"en": "Modern", "ru": "Современный", "ka": "თანამედროვე"}'::jsonb, 'Contemporary interior: large-format light grey porcelain floor, warm white walls, handleless cabinetry, black metal accents, hidden LED lighting', ARRAY['#e6e4df','#8b8a86','#2b2a28'], 1, true, now()),
  ('style_minimal', 'minimal', '{"en": "Minimalism", "ru": "Минимализм", "ka": "მინიმალიზმი"}'::jsonb, 'Minimalist interior: seamless pale microcement floor, white walls, very few objects, clean lines, built-in storage, calm neutral palette', ARRAY['#f3f1ec','#d7d2c8','#a8a196'], 2, true, now()),
  ('style_modern_classic', 'modern_classic', '{"en": "Modern classic", "ru": "Современная классика", "ka": "თანამედროვე კლასიკა"}'::jsonb, 'Modern classic interior: herringbone oak parquet, wall mouldings painted soft beige, brass details, elegant upholstered furniture', ARRAY['#ece3d4','#b99a6b','#5b4a3a'], 3, true, now()),
  ('style_loft', 'loft', '{"en": "Loft", "ru": "Лофт", "ka": "ლოფტი"}'::jsonb, 'Loft interior: dark stained wood floor, one exposed red brick accent wall, concrete-look ceiling, black steel and leather, industrial pendant lights', ARRAY['#8d5a45','#4a4440','#1f1d1a'], 4, true, now()),
  ('style_japandi', 'japandi', '{"en": "Japandi", "ru": "Джапанди", "ka": "ჯაპანდი"}'::jsonb, 'Japandi interior: light ash floor, warm off-white plaster walls, low natural-wood furniture, paper lamps, muted earthy tones', ARRAY['#ede6da','#b8a58a','#5e5a4f'], 5, true, now()),
  ('style_mediterranean', 'mediterranean', '{"en": "Mediterranean", "ru": "Средиземноморский", "ka": "ხმელთაშუაზღვიური"}'::jsonb, 'Mediterranean interior: terracotta tile floor, lime-washed white walls, arched details, rattan and olive wood, blue accents', ARRAY['#f2ece2','#c46f47','#3f6c8a'], 6, true, now()),
  ('style_neoclassic', 'neoclassic', '{"en": "Neoclassic", "ru": "Неоклассика", "ka": "ნეოკლასიკა"}'::jsonb, 'Neoclassical interior: light marble-look floor, cream walls with classic panelling, symmetrical layout, refined furniture with curved legs, crystal chandelier', ARRAY['#f1ece3','#d2c3a7','#8f7d62'], 7, true, now());

-- Furniture adds to every variant (price list version 1).
INSERT INTO "operation_pricing" ("id", "operation", "option", "credits", "version", "active") VALUES
  ('price_renovation_furniture_v1', 'renovation', 'furniture', 1, 1, true);
