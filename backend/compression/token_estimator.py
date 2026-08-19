"""
TokenEstimator - Estimate token counts for text.

GPU/LLM operations work in tokens, not characters or words.
This module provides accurate token estimation without requiring
the actual tokenizer (which may not be available locally).
"""

import re
from typing import List, Tuple, Dict, Any
from dataclasses import dataclass
from enum import Enum


class TokenizerType(Enum):
    """Supported tokenizer approximations"""
    GPT4 = "gpt4"           # ~4 chars per token
    CLAUDE = "claude"       # ~3.5 chars per token
    LLAMA = "llama"         # ~4 chars per token
    SIMPLE = "simple"       # Word-based estimate


@dataclass
class TokenEstimate:
    """Result of token estimation"""
    token_count: int
    char_count: int
    word_count: int
    line_count: int
    estimated_cost_1k: float  # Cost per 1k tokens (configurable)


class TokenEstimator:
    """
    Estimate token counts without access to actual tokenizer.

    Uses heuristics based on known tokenizer behaviors:
    - Average characters per token varies by model
    - Special characters, numbers, code affect tokenization
    - Whitespace and punctuation patterns matter
    """

    # Characters per token by tokenizer type
    CHARS_PER_TOKEN = {
        TokenizerType.GPT4: 4.0,
        TokenizerType.CLAUDE: 3.5,
        TokenizerType.LLAMA: 4.0,
        TokenizerType.SIMPLE: 5.0,  # Word-based, more conservative
    }

    # Cost per 1k tokens (input) - update as needed
    COSTS_PER_1K = {
        TokenizerType.GPT4: 0.03,
        TokenizerType.CLAUDE: 0.015,
        TokenizerType.LLAMA: 0.0,  # Self-hosted
        TokenizerType.SIMPLE: 0.01,
    }

    def __init__(self, tokenizer_type: TokenizerType = TokenizerType.CLAUDE):
        self.tokenizer_type = tokenizer_type
        self.chars_per_token = self.CHARS_PER_TOKEN[tokenizer_type]
        self.cost_per_1k = self.COSTS_PER_1K[tokenizer_type]

    def estimate(self, text: str) -> TokenEstimate:
        """
        Estimate tokens for a piece of text.

        The estimation accounts for:
        - Base character count
        - Code blocks (more tokens per char)
        - Numbers (often single tokens)
        - Special characters
        - Whitespace patterns
        """
        if not text:
            return TokenEstimate(0, 0, 0, 0, 0.0)

        char_count = len(text)
        word_count = len(text.split())
        line_count = text.count('\n') + 1

        # Base estimate
        base_tokens = char_count / self.chars_per_token

        # Adjustments
        adjustments = 1.0

        # Code blocks use more tokens (syntax, indentation)
        code_blocks = len(re.findall(r'```[\s\S]*?```', text))
        if code_blocks > 0:
            adjustments *= 1.15

        # Numbers often tokenize as single tokens
        numbers = len(re.findall(r'\d+', text))
        if numbers > 10:
            adjustments *= 0.95

        # URLs tokenize inefficiently
        urls = len(re.findall(r'https?://\S+', text))
        if urls > 0:
            adjustments *= 1.1

        # JSON/structured data
        if text.count('{') > 5 or text.count('[') > 5:
            adjustments *= 1.1

        # Apply adjustments
        token_count = int(base_tokens * adjustments)

        # Calculate cost
        cost = (token_count / 1000) * self.cost_per_1k

        return TokenEstimate(
            token_count=token_count,
            char_count=char_count,
            word_count=word_count,
            line_count=line_count,
            estimated_cost_1k=cost
        )

    def estimate_batch(self, texts: List[str]) -> List[TokenEstimate]:
        """Estimate tokens for multiple texts"""
        return [self.estimate(text) for text in texts]

    def estimate_conversation(self, messages: List[Dict[str, Any]]) -> TokenEstimate:
        """
        Estimate tokens for a conversation.

        Accounts for message structure overhead (role tags, etc.)
        """
        total_tokens = 0
        total_chars = 0
        total_words = 0
        total_lines = 0

        for msg in messages:
            content = msg.get('content', '')
            estimate = self.estimate(content)

            total_tokens += estimate.token_count
            total_chars += estimate.char_count
            total_words += estimate.word_count
            total_lines += estimate.line_count

            # Add overhead for message structure
            total_tokens += 4  # ~4 tokens for role, separators

        cost = (total_tokens / 1000) * self.cost_per_1k

        return TokenEstimate(
            token_count=total_tokens,
            char_count=total_chars,
            word_count=total_words,
            line_count=total_lines,
            estimated_cost_1k=cost
        )

    def split_to_token_limit(self, text: str, max_tokens: int) -> List[str]:
        """
        Split text into chunks that fit within token limit.

        Tries to split on sentence/paragraph boundaries.
        """
        estimate = self.estimate(text)
        if estimate.token_count <= max_tokens:
            return [text]

        chunks = []
        # Split on paragraphs first
        paragraphs = text.split('\n\n')

        current_chunk = []
        current_tokens = 0

        for para in paragraphs:
            para_estimate = self.estimate(para)

            if current_tokens + para_estimate.token_count > max_tokens:
                if current_chunk:
                    chunks.append('\n\n'.join(current_chunk))
                    current_chunk = []
                    current_tokens = 0

                # If single paragraph exceeds limit, split by sentences
                if para_estimate.token_count > max_tokens:
                    sentences = re.split(r'(?<=[.!?])\s+', para)
                    for sentence in sentences:
                        sent_estimate = self.estimate(sentence)
                        if current_tokens + sent_estimate.token_count > max_tokens:
                            if current_chunk:
                                chunks.append(' '.join(current_chunk))
                            current_chunk = [sentence]
                            current_tokens = sent_estimate.token_count
                        else:
                            current_chunk.append(sentence)
                            current_tokens += sent_estimate.token_count
                else:
                    current_chunk = [para]
                    current_tokens = para_estimate.token_count
            else:
                current_chunk.append(para)
                current_tokens += para_estimate.token_count

        if current_chunk:
            chunks.append('\n\n'.join(current_chunk))

        return chunks

    def calculate_compression_ratio(self, original: str, compressed: str) -> float:
        """Calculate compression ratio based on tokens"""
        original_tokens = self.estimate(original).token_count
        compressed_tokens = self.estimate(compressed).token_count

        if compressed_tokens == 0:
            return float('inf')

        return original_tokens / compressed_tokens


# Convenience function
def estimate_tokens(text: str, model: str = "claude") -> int:
    """Quick token estimation"""
    tokenizer_map = {
        "claude": TokenizerType.CLAUDE,
        "gpt4": TokenizerType.GPT4,
        "gpt-4": TokenizerType.GPT4,
        "llama": TokenizerType.LLAMA,
    }
    tokenizer_type = tokenizer_map.get(model.lower(), TokenizerType.CLAUDE)
    estimator = TokenEstimator(tokenizer_type)
    return estimator.estimate(text).token_count
