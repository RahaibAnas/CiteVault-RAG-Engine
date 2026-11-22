# CiteVault — Conversational RAG Document Assistant

CiteVault is a Django REST API for building project-based, conversational Retrieval-Augmented Generation (RAG) experiences. Users can create projects, upload documents, ask questions about their content, and continue the conversation with context from previous messages.

Each project has its own document workspace and Chroma vector collection. Document ingestion runs asynchronously with Celery and Redis, while chat requests retrieve and rerank relevant document chunks before generating a grounded answer.

## Highlights

- **Project-based document management** — create, list, update, and delete projects.
- **Multiple document formats** — supports PDF, DOCX, and TXT ingestion.
- **Asynchronous processing** — Celery workers process uploaded documents outside the request-response cycle.
- **Text chunking** — uses `RecursiveCharacterTextSplitter` with a 1,000-character chunk size and 100-character overlap.
- **Vector search** — creates project-specific Chroma collections using OpenAI-compatible embeddings.
- **Multi-query retrieval** — transforms a question into alternative phrasings to broaden retrieval.
- **Document reranking** — sends retrieved passages to a configurable reranking API and uses the top-ranked results.
- **Conversational chat memory** — stores user and assistant messages in PostgreSQL and includes recent history in subsequent LLM requests.
- **Grounded answers** — prompts the assistant to answer from retrieved document context, identify missing information, and avoid inventing unsupported facts.
- **Source references** — returns source document identifiers, filenames, and chunk indexes with answers.
- **Ownership-aware API design** — project and document access should be scoped to the authenticated user.

## How it works

```mermaid
flowchart TD
    A[User uploads documents] --> B[Django REST API]
    B --> C[Save document records and files]
    C --> D[Queue Celery task]
    D --> E[Redis broker]
    E --> F[Celery worker]
    F --> G[Load PDF, DOCX, or TXT]
    G --> H[Split into text chunks]
    H --> I[Generate embeddings]
    I --> J[Project-specific Chroma collection]

    K[User asks a question] --> L[Chat API]
    L --> M[Load conversation history]
    M --> N[Generate alternative search queries]
    N --> O[Search Chroma]
    O --> P[Deduplicate retrieved chunks]
    P --> Q[External reranking API]
    Q --> R[LLM receives context and chat history]
    R --> S[Save assistant response]
    S --> T[Return answer and sources]
```

### Document ingestion

1. The API receives one or more files for a project.
2. The documents are saved and a Celery task is queued.
3. The worker loads supported files using LangChain document loaders.
4. Text is split into overlapping chunks.
5. Each chunk receives metadata such as its filename, document ID, project ID, and chunk index.
6. Chunks are embedded in batches and stored in the project's Chroma collection.
7. The document processing status is updated.

### Conversational retrieval

1. The chat endpoint loads previous messages for the project.
2. Query transformation creates alternative phrasings of the current question.
3. Chroma similarity search retrieves relevant chunks for each query.
4. Duplicate results are removed.
5. The reranking service orders the retrieved passages by relevance.
6. The chat model receives the retrieved context, conversation history, and current question.
7. The response and its source metadata are returned; the conversation messages are persisted.

## Technology stack

| Area | Technology |
|---|---|
| Backend API | Python, Django, Django REST Framework |
| Database | PostgreSQL |
| Background jobs | Celery |
| Message broker / result backend | Redis |
| LLM orchestration | LangChain |
| Embeddings and chat model interface | `langchain-openai` |
| Vector database | Chroma |
| Document loaders | LangChain Community |
| Supported file formats | PDF, DOCX, TXT |
| Reranking | Configurable HTTP reranking API |

The model provider is configurable through an OpenAI-compatible API base URL. The environment variable names in the current implementation are listed below.

## Project structure

A simplified layout:

```text
CiteVault/
├── config/
│   ├── __init__.py
│   ├── celery.py
│   ├── settings.py
│   └── urls.py
├── accounts/
├── projects/
│   ├── models.py
│   ├── serializers.py
│   ├── views.py
│   ├── services.py
│   └── urls.py
├── user_projects/
│   └── ...                 # Project-specific uploaded files and vectors
├── manage.py
└── pyproject.toml
```

Your actual app and module names may differ. Keep credentials and local data directories out of version control.

## Getting started

### Prerequisites

- Python
- PostgreSQL
- Redis
- `uv` (used for dependency and command management in this project)
- An API key for the configured model provider
- Credentials and endpoint details for the reranking service

### 1. Clone the repository

```bash
git clone <YOUR_GITHUB_REPOSITORY_URL>
cd CiteVault
```

### 2. Install dependencies

If the repository includes a `pyproject.toml` and `uv.lock`:

```bash
uv sync
```

Otherwise, add the packages used by the application to your project environment. The core packages include Django, Django REST Framework, Celery, Redis, LangChain, `langchain-community`, `langchain-openai`, `langchain-chroma`, `langchain-text-splitters`, `pypdf`, and `docx2txt`.

### 3. Configure environment variables

Create a `.env` file in the project root:

```env
# Model provider
open_router_RAG_key=your_model_provider_api_key
BASE_URL=your_openai_compatible_api_base_url
embedd_model=your_embedding_model_name
chat_model=your_chat_model_name

# Ingestion and retrieval
MAX_CHUNKS_PER_DOCUMENT=500
EMBEDDING_BATCH_SIZE=64
RETRIEVAL_K=4

# Reranking service
RERANK_MODEL=your_reranking_model_name
RERANK_URL=your_reranking_api_endpoint
```

Use values that match the models and service you have configured. Do not commit `.env` or real API keys to GitHub.

> Implementation note: the current chat retrieval code uses `k=4` directly in the similarity-search call. `RETRIEVAL_K` is read from the environment in the service module, but should be wired into that call if you want the setting to control retrieval dynamically.

### 4. Configure PostgreSQL

Create a PostgreSQL database and configure the database connection in your Django settings (or the environment-based settings used by your project).

### 5. Start Redis

On Ubuntu systems with Redis installed as a service:

```bash
sudo systemctl start redis
redis-cli ping
```

The expected response is:

```text
PONG
```

The Celery broker and result backend can be configured in Django settings:

```python
CELERY_BROKER_URL = "redis://localhost:6379/0"
CELERY_RESULT_BACKEND = "redis://localhost:6379/1"
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
```

### 6. Run database migrations

```bash
uv run manage.py makemigrations
uv run manage.py migrate
```

### 7. Start the Django development server

```bash
uv run manage.py runserver
```

### 8. Start the Celery worker

In a separate terminal, from the project root:

```bash
uv run celery -A config worker --loglevel=info
```

The Celery app must be exposed from `config/__init__.py`. Since the current processing tasks are defined in `projects/services.py` rather than the default `tasks.py`, configure discovery accordingly, for example:

```python
app.autodiscover_tasks(related_name="services")
```

Replace `config` and `projects` with your actual Django project and app package names if they differ.

## API overview

The routes below reflect the API structure used by the project. All project and document operations should require authentication and verify that the requested project belongs to the authenticated user.

| Method | Endpoint | Purpose |
|---|---|---|
| `POST` | `/api/accounts/register/` | Register an account |
| `POST` | `/api/accounts/login/` | Log in and obtain an access token |
| `GET` | `/api/accounts/profile/` | Get the authenticated user's profile |
| `POST` | `/api/projects/` | Create a project |
| `GET` | `/api/projects/` | List the user's projects |
| `GET` | `/api/projects/{project_id}/` | Retrieve project details |
| `PATCH` | `/api/projects/{project_id}/` | Update a project |
| `DELETE` | `/api/projects/{project_id}/` | Delete a project |
| `POST` | `/api/projects/{project_id}/documents/` | Upload one or more documents |
| `GET` | `/api/projects/{project_id}/documents/` | List project documents |
| `DELETE` | `/api/projects/{project_id}/documents/{document_id}/` | Delete a document |
| `POST` | `/api/projects/{project_id}/chat/` | Ask a question in the project conversation |
| `GET` | `/api/projects/{project_id}/chat/history/` | Retrieve project chat history |

Check your Django URL configuration for the exact routes enabled in your current branch.

## Example API requests

### Authentication

Obtain an access token using your login endpoint. Pass it in subsequent requests:

```http
Authorization: Bearer <ACCESS_TOKEN>
```

### Create a project

```http
POST /api/projects/
Content-Type: application/json
Authorization: Bearer <ACCESS_TOKEN>
```

```json
{
  "name": "Research Project",
  "description": "A project for exploring research documents."
}
```

### Upload documents

Send files as multipart form data. Use the same `files` key for each file:

```bash
curl -X POST \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -F "files=@document.pdf" \
  -F "files=@notes.docx" \
  http://127.0.0.1:8000/api/projects/<PROJECT_ID>/documents/
```

Supported extensions in the current ingestion service: `.pdf`, `.docx`, and `.txt`.

### Ask a question

```http
POST /api/projects/{project_id}/chat/
Content-Type: application/json
Authorization: Bearer <ACCESS_TOKEN>
```

```json
{
  "question": "What are the main findings in these documents?"
}
```

### Ask a follow-up question

```json
{
  "question": "Can you explain the second finding in more detail?"
}
```

The chat service uses saved conversation messages as context for follow-up questions.

### Retrieve chat history

```http
GET /api/projects/{project_id}/chat/history/
Authorization: Bearer <ACCESS_TOKEN>
```

The response contains the persisted user and assistant messages for that project's conversation.

## Document processing and status

Document ingestion is asynchronous. After upload, a document may be pending or processing before it reaches a final state.

The current service uses these processing states:

- `PENDING` — waiting for background processing.
- `PROCESSING` — being loaded, split, embedded, and stored.
- `COMPLETED` — successfully processed.
- `FAILED` — processing failed.

The chat endpoint should be used after the project's documents have completed processing.

## Configuration and implementation notes

- The vector directory is organized by user and project under `BASE_DIR/user_projects/`.
- Each project uses a collection name derived from its project ID.
- The current chunking configuration is 1,000 characters with 100 characters of overlap.
- The ingestion service limits chunks per document using `MAX_CHUNKS_PER_DOCUMENT`.
- Embedding calls are grouped using `EMBEDDING_BATCH_SIZE`.
- Query transformation currently generates three alternative phrasings and also searches with the original question.
- Similarity search currently requests four results per transformed query.
- Retrieved chunks are deduplicated before reranking.
- The reranker is called through `RERANK_URL` with `RERANK_MODEL`.
- Chat prompts instruct the model to ground factual claims in retrieved document context and to state when the documents do not provide enough information.

## Running tests

Run your Django tests with:

```bash
uv run manage.py test
```

You can also use an API integration script to test registration, login, project operations, document uploads, document processing, conversational chat, and chat-history retrieval.

For an end-to-end chat test, make sure:

1. PostgreSQL is running.
2. Redis is running.
3. The Django development server is running.
4. A Celery worker is running.
5. The model and reranking API credentials are configured.
6. At least one document has completed processing in the project.

## Security considerations

- Never commit API keys, passwords, database credentials, or `.env` files.
- Scope project and document queries to the authenticated user.
- Validate file extensions, file sizes, and file contents before processing.
- Treat uploaded document text as untrusted input when constructing LLM prompts.
- Apply request limits and authentication throttling before deploying publicly.
- Configure CORS, allowed hosts, HTTPS, and production secrets appropriately.
- Back up PostgreSQL data and any persistent document/vector storage you need to retain.

## Current scope and future improvements

Potential next steps for the project include:

- Separate conversations within a project.
- Configurable chat-history window and token-aware history trimming.
- Streaming chat responses.
- More robust file-content validation and ingestion error reporting.
- Retry-safe vector updates and cleanup.
- Pagination and filtering for documents and chat history.
- Automated tests for retrieval quality and source-grounded answers.
- Production deployment with persistent storage and monitored background workers.

## Contributing

Contributions, bug reports, and suggestions are welcome. Open an issue to discuss a change before submitting a pull request.

## License

Add a license before distributing or accepting external contributions. Until a license is added, the repository's code remains under its default copyright status.
