"""Generate matching configuration fragments for a dedicated local Ollama host.

No hardware detection, automatic tuning, restarts or file writes.
Review the fragments and validate on real hardware before adoption.
"""
import argparse
import json
import sys


def plan(parallel, context, output, keep_alive, port, connections, rate, queue):
    for value, low, high in ((parallel, 1, 8), (context, 4096, 32768),
                             (output, 128, 768), (keep_alive, 0, 3600),
                             (port, 1024, 65535), (connections, 4, 64),
                             (rate, 1, 240), (queue, 1, 16)):
        if type(value) is not int or not low <= value <= high:
            raise ValueError("Resource parameter out of range")
    if parallel >= connections or queue > connections:
        raise ValueError("Keep connection headroom and bound the model queue")
    gateway = {
        "ECONOMIC_AI_OLLAMA_PORT": port,
        "ECONOMIC_AI_MAX_CONNECTIONS": connections,
        "ECONOMIC_AI_MAX_INFERENCE": parallel,
        "ECONOMIC_AI_RATE_LIMIT": rate,
        "ECONOMIC_AI_CONTEXT_TOKENS": context,
        "ECONOMIC_AI_MAX_OUTPUT_TOKENS": output,
        "ECONOMIC_AI_KEEP_ALIVE_SECONDS": keep_alive,
    }
    ollama = {
        "OLLAMA_HOST": "127.0.0.1:" + str(port),
        "OLLAMA_NO_CLOUD": 1,
        "OLLAMA_MAX_LOADED_MODELS": 1,
        "OLLAMA_NUM_PARALLEL": parallel,
        "OLLAMA_MAX_QUEUE": queue,
        "OLLAMA_CONTEXT_LENGTH": context,
        "OLLAMA_KV_CACHE_TYPE": "f16",
    }
    return {
        "gateway_env_fragment": "\n".join(f"{key}={value}" for key, value in gateway.items()),
        "ollama_systemd_dropin": "[Service]\n" + "\n".join(
            f'Environment="{key}={value}"' for key, value in ollama.items()),
        "parallel_context_tokens": parallel * context,
        "prompt_byte_budget": min(16000, max(1024, (context-output-256)*2)),
        "scope": "Configuration plan only; context product is not a memory estimate. "
                 "No measured speed or capacity. Preserve existing settings outside these fragments.",
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--parallel", type=int, required=True)
    parser.add_argument("--context", type=int, default=8192)
    parser.add_argument("--output", type=int, default=768)
    parser.add_argument("--keep-alive", type=int, default=300)
    parser.add_argument("--port", type=int, default=11434)
    parser.add_argument("--connections", type=int, default=12)
    parser.add_argument("--rate", type=int, default=12)
    parser.add_argument("--queue", type=int, default=4)
    args = parser.parse_args()
    try:
        result = plan(args.parallel, args.context, args.output, args.keep_alive,
                      args.port, args.connections, args.rate, args.queue)
    except ValueError as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
