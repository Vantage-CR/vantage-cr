# 0003 — BYO model provider; no proxying or logging of AI traffic

Status: locked (concept §2)

## Context

Model-agnosticism is a trust and cost decision: the user picks and pays their own provider.

## Decision

The user configures their own model/provider; keys and requests go straight from the user's
machine (webview) to the provider in both desktop and hosted deployments. The tool never
proxies or logs API traffic. Implementation: Vercel AI SDK provider registry (Anthropic,
OpenAI-compatible — covering OpenRouter/Ollama/local — Google, etc.); keys in the OS keychain
on desktop.

## Consequences

No inference infrastructure to run or bill. Combined with 0001: the attached model must be
treated as untrusted input at every boundary.
