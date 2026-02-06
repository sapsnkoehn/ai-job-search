# AI Job Search

An AI-powered job search application that helps you find, track, and apply to jobs intelligently.

## Features

- **Job Aggregation**: Scrape and aggregate jobs from multiple sources (Adzuna, Careerjet, StepStone)
- **AI Matching**: Use OpenAI to match your skills and preferences with job listings
- **Application Tracking**: Track your job applications and their status
- **Saved Searches**: Save search criteria and run them on schedule
- **Background Job Processing**: Queue-based system for scraping and classification
- **Modern Frontend**: Vue 3 + PrimeVue dashboard for managing job searches

## Tech Stack

### Backend
- **Runtime**: [Bun](https://bun.sh/) - Fast JavaScript runtime
- **Framework**: [Hono](https://hono.dev/) - Lightweight web framework
- **Database**: SQLite with [Drizzle ORM](https://orm.drizzle.team/)
- **Validation**: [Zod](https://zod.dev/) - TypeScript-first schema validation
- **AI**: [OpenAI](https://openai.com/) - GPT models for intelligent matching
- **Auth**: [Lucia](https://lucia-auth.com/) - Session-based authentication
- **Testing**: [Vitest](https://vitest.dev/) + Bun Test

### Frontend
- **Framework**: [Vue 3](https://vuejs.org/) with Composition API
- **UI Library**: [PrimeVue](https://primevue.org/) v4
- **State Management**: [Pinia](https://pinia.vuejs.org/)
- **Routing**: [Vue Router](https://router.vuejs.org/)
- **Build Tool**: [Vite](https://vitejs.dev/)

## Getting Started

### Prerequisites

- [Bun](https://bun.sh/) v1.1 or higher

### Installation

1. Clone the repository:
   ```bash
   git clone <repository-url>
   cd ai-job-search
   ```

2. Install backend dependencies:
   ```bash
   bun install
   ```

3. Install frontend dependencies:
   ```bash
   cd frontend && bun install && cd ..
   ```

4. Set up environment variables:
   ```bash
   cp .env.example .env
   # Edit .env with your API keys and configuration
   ```

5. Run database migrations:
   ```bash
   bun run db:push
   ```

6. Start the development servers:
   ```bash
   # Terminal 1: Backend
   bun run dev
   
   # Terminal 2: Frontend
   cd frontend && bun run dev
   ```

## Environment Variables

See `.env.example` for all required variables. Key ones include:

- `DATABASE_URL` - SQLite database path
- `OPENAI_API_KEY` - For AI-powered job matching
- `ADZUNA_APP_ID` / `ADZUNA_APP_KEY` - For Adzuna job search API
- `CAREERJET_AFFID` - For CareerJet job search API
- `STEPSTONE_EMAIL` / `STEPSTONE_PASSWORD` - For StepStone scraping
- `SESSION_SECRET` - Secret for session encryption (min 32 chars)

## Backend Scripts

| Command | Description |
|---------|-------------|
| `bun run dev` | Start backend with hot reload |
| `bun run start` | Start production server |
| `bun run build` | Build for production |
| `bun run test` | Run tests |
| `bun run test:unit` | Run unit tests only |
| `bun run test:integration` | Run integration tests only |
| `bun run test:coverage` | Run tests with coverage |
| `bun run lint` | Lint code with Biome |
| `bun run format` | Format code with Biome |
| `bun run check` | Lint and format with Biome |
| `bun run db:generate` | Generate database migrations |
| `bun run db:push` | Push schema changes to database |
| `bun run db:studio` | Open Drizzle Studio |
| `bun run seed` | Seed the database |

## Frontend Scripts

| Command | Description |
|---------|-------------|
| `bun run dev` | Start Vite dev server |
| `bun run build` | Build for production |
| `bun run preview` | Preview production build |
| `bun run type-check` | Type check with vue-tsc |

## Project Structure

```
ai-job-search/
├── src/                    # Backend source code
│   ├── index.ts           # Application entry point
│   ├── server.ts          # Hono server setup
│   ├── api/               # API routes and validators
│   │   ├── routes/        # Route handlers
│   │   └── validators/    # Zod schemas
│   ├── auth/              # Authentication (Lucia)
│   ├── config/            # Environment configuration
│   ├── db/                # Database schema and connection
│   ├── jobs/              # Background job queue system
│   │   ├── handlers/      # Job type handlers
│   │   ├── queue.ts       # Queue operations
│   │   └── processor.ts   # Job processor
│   ├── middleware/        # Hono middleware
│   ├── scrapers/          # Job site scrapers
│   ├── types/             # TypeScript types
│   └── utils/             # Utility functions
├── frontend/              # Vue 3 frontend
│   ├── src/
│   │   ├── api/           # API client
│   │   ├── components/    # Vue components
│   │   ├── router/        # Vue Router config
│   │   ├── stores/        # Pinia stores
│   │   ├── types/         # TypeScript types
│   │   └── views/         # Page components
│   └── ...
├── tests/                 # Test files
│   ├── unit/              # Unit tests
│   ├── integration/       # Integration tests
│   └── setup.ts           # Test setup
├── scripts/               # Utility scripts
└── drizzle/               # Database migrations
```

## API Endpoints

### Authentication
- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login
- `POST /api/auth/logout` - Logout
- `GET /api/auth/me` - Get current user

### Listings
- `GET /api/listings` - List job listings (with filtering)
- `GET /api/listings/:id` - Get single listing
- `PUT /api/listings/:id` - Update listing
- `DELETE /api/listings/:id` - Delete listing
- `GET /api/listings/stats` - Get listing statistics

### Saved Searches
- `GET /api/searches` - List saved searches
- `POST /api/searches` - Create saved search
- `GET /api/searches/:id` - Get single search
- `PUT /api/searches/:id` - Update search
- `DELETE /api/searches/:id` - Delete search
- `POST /api/searches/:id/run` - Run search now

### Settings
- `GET /api/settings` - Get user settings
- `PUT /api/settings` - Update user settings

## Known Limitations / TODOs

The following features have placeholder implementations:

- **Email notifications** - Notification handler logs but doesn't send actual emails
- **Webhook notifications** - Placeholder for webhook integration
- **Full AI classification** - Uses keyword matching; OpenAI integration ready but not implemented
- **LinkedIn scraper** - Placeholder; requires careful implementation due to TOS

These are documented with `TODO` comments in the code and are ready for implementation when external services are configured.

## License

MIT
