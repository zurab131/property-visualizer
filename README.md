# property-visualizer

Рабочее название. SaaS-платформа для рынка новостроек: виртуальный ремонт пустых квартир (чёрный / белый / зелёный каркас), 3D-модель квартиры по плану, туры 360° и 3D-прогулки по видео.

- Полное ТЗ и стартовый промпт: [`docs/SPEC.md`](docs/SPEC.md)
- Правила работы для Claude Code: [`CLAUDE.md`](CLAUDE.md)
- Архитектура: [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) · План: [`docs/ROADMAP.md`](docs/ROADMAP.md) · Дизайн: [`docs/DESIGN.md`](docs/DESIGN.md)
- Развёртывание в облаке: [`docs/DEPLOY.md`](docs/DEPLOY.md)

**Staging:** ссылка появится после подключения Vercel (см. `docs/DEPLOY.md`, шаг 1).

## Стек

Next.js 16 (App Router) + TypeScript · Tailwind CSS 4 · next-intl (ka / ru / en) · Framer Motion · Vitest · Playwright · GitHub Actions · Vercel (Франкфурт).

Название, логотип и цвета бренда — в одном файле: [`src/config/brand.ts`](src/config/brand.ts).

## Команды

```bash
pnpm install
pnpm dev          # локальный сервер
pnpm check        # линтер, типы, форматирование, юнит-тесты
pnpm build        # production-сборка
pnpm test:e2e     # e2e-тесты (после build)
```
