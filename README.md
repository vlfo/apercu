# apercu
Apercu turns documents into personalized learning experiences with AI-generated mnemonics, explanations, flashcards, and quizzes. Learn smarter, remember longer.


Apercu is being built with the assistance of Deepseek V4.1 Flash and Solar Pro 4


## Settings

Apercu reads these environment variables, in the shell or in `.env`:

- `TRUST_PROXY` (default `0`): set it to `1` when a reverse proxy sits in front of Apercu. Apercu then takes the visitor address from the `X-Forwarded-For` header. Turn this on only when a proxy you control sets that header.
- `GLOBAL_RATE_LIMIT` (default `600`): page and API requests per minute for all visitors together.
- `PAGE_RATE_LIMIT` (default `180`): page requests per minute for each visitor address.
- `GENERATE_RATE_LIMIT` (default `5`): study guide builds per minute for each visitor address.
- `GENERATE_HOURLY_LIMIT` (default `20`): study guide builds per hour for each visitor address.
- `MAX_CONCURRENT_GENERATES` (default `3`): study guide builds that run at the same time.
- `MAX_CONCURRENT_CONNECTIONS` (default `64`): connections that stay open at the same time.
- `REQUEST_READ_TIMEOUT` (default `20`): seconds a connection may take to send its request.
