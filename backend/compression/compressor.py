"""
ContextCompressor - Compress conversation context for efficient storage.

The compression algorithm:
1. Semantically chunk the content
2. Extract key information (entities, topics, facts)
3. Generate compressed representation
4. Create LLM-readable format that can be "untangled"

The compressed format is designed to be:
- Readable by LLMs
- Significantly smaller than original
- Lossless for key information
- Reversible to meaningful context
"""

import re
import hashlib
import json
from typing import List, Tuple, Dict, Any, Optional
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from abc import ABC, abstractmethod

from .token_estimator import TokenEstimator
from .semantic_chunker import SemanticChunker, SemanticChunk, ChunkType


class CompressionLevel(Enum):
    """Compression aggressiveness levels"""
    MINIMAL = 1     # Keep most detail, ~50% reduction
    MODERATE = 2    # Balanced, ~70% reduction
    AGGRESSIVE = 3  # Maximum compression, ~85% reduction
    EXTREME = 4     # Only key facts, ~95% reduction


@dataclass
class CompressionResult:
    """Result of compression operation"""
    compressed_text: str
    original_tokens: int
    compressed_tokens: int
    compression_ratio: float
    original_hash: str
    compression_level: CompressionLevel
    metadata: Dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> Dict[str, Any]:
        return {
            'compressed_text': self.compressed_text,
            'original_tokens': self.original_tokens,
            'compressed_tokens': self.compressed_tokens,
            'compression_ratio': self.compression_ratio,
            'original_hash': self.original_hash,
            'compression_level': self.compression_level.name,
            'metadata': self.metadata
        }


class CompressionStrategy(ABC):
    """Base class for compression strategies"""

    @abstractmethod
    def compress(self, chunks: List[SemanticChunk]) -> str:
        pass


class ExtractiveCompression(CompressionStrategy):
    """
    Extractive compression - keep important parts, remove filler.

    Good for MINIMAL and MODERATE levels.
    """

    def __init__(self, importance_threshold: float = 0.3):
        self.importance_threshold = importance_threshold

    def compress(self, chunks: List[SemanticChunk]) -> str:
        # Filter by importance
        important_chunks = [
            c for c in chunks
            if c.importance_score >= self.importance_threshold
        ]

        # Sort by importance
        important_chunks.sort(key=lambda c: c.importance_score, reverse=True)

        # Format output
        parts = []
        for chunk in important_chunks:
            # Clean and condense the content
            content = self._condense(chunk.content)
            type_marker = chunk.chunk_type.value[0].upper()  # S, Q, A, I, etc.
            parts.append(f"[{type_marker}] {content}")

        return '\n'.join(parts)

    def _condense(self, text: str) -> str:
        """Remove filler words and redundancy"""
        # Remove common filler phrases
        fillers = [
            r'\b(basically|actually|literally|really|very|just|so|like)\b',
            r'\b(i think|i believe|i guess|in my opinion)\b',
            r'\b(you know|i mean|kind of|sort of)\b',
        ]

        result = text
        for filler in fillers:
            result = re.sub(filler, '', result, flags=re.IGNORECASE)

        # Collapse multiple spaces
        result = re.sub(r'\s+', ' ', result).strip()

        return result


class AbstractiveCompression(CompressionStrategy):
    """
    Abstractive compression - summarize and restructure.

    For AGGRESSIVE and EXTREME levels.
    Note: Full implementation would use an LLM for summarization.
    This is a rule-based approximation.
    """

    def compress(self, chunks: List[SemanticChunk]) -> str:
        # Group chunks by type
        by_type: Dict[ChunkType, List[SemanticChunk]] = {}
        for chunk in chunks:
            if chunk.chunk_type not in by_type:
                by_type[chunk.chunk_type] = []
            by_type[chunk.chunk_type].append(chunk)

        parts = []

        # Extract questions and answers as Q&A pairs
        if ChunkType.QUESTION in by_type and ChunkType.ANSWER in by_type:
            questions = by_type[ChunkType.QUESTION]
            answers = by_type[ChunkType.ANSWER]
            for q, a in zip(questions, answers):
                q_summary = self._extract_key_point(q.content)
                a_summary = self._extract_key_point(a.content)
                parts.append(f"Q:{q_summary}→A:{a_summary}")

        # Extract key statements
        if ChunkType.STATEMENT in by_type:
            statements = by_type[ChunkType.STATEMENT]
            high_importance = [s for s in statements if s.importance_score > 0.6]
            for stmt in high_importance[:5]:  # Top 5
                key_point = self._extract_key_point(stmt.content)
                parts.append(f"•{key_point}")

        # Extract instructions
        if ChunkType.INSTRUCTION in by_type:
            for instr in by_type[ChunkType.INSTRUCTION]:
                key_point = self._extract_key_point(instr.content)
                parts.append(f"→{key_point}")

        # Collect all topics and entities
        all_topics = set()
        all_entities = set()
        for chunk in chunks:
            all_topics.update(chunk.topics)
            all_entities.update(chunk.entities)

        if all_topics:
            parts.append(f"[TOPICS:{','.join(all_topics)}]")
        if all_entities:
            parts.append(f"[ENTITIES:{','.join(list(all_entities)[:10])}]")

        return '\n'.join(parts)

    def _extract_key_point(self, text: str, max_words: int = 20) -> str:
        """Extract the key point from text"""
        # Take first sentence
        sentences = re.split(r'(?<=[.!?])\s+', text)
        first = sentences[0] if sentences else text

        # Truncate to max words
        words = first.split()[:max_words]
        result = ' '.join(words)

        if len(words) == max_words and len(sentences[0].split()) > max_words:
            result += '...'

        return result


class StructuredCompression(CompressionStrategy):
    """
    Structured compression - create a structured representation.

    Creates a JSON-like format that's both compact and LLM-parseable.
    """

    def compress(self, chunks: List[SemanticChunk]) -> str:
        structure = {
            'facts': [],
            'questions': [],
            'instructions': [],
            'topics': set(),
            'entities': set(),
        }

        for chunk in chunks:
            # Collect metadata
            structure['topics'].update(chunk.topics)
            structure['entities'].update(chunk.entities)

            # Categorize content
            key_point = self._to_fact(chunk.content)

            if chunk.chunk_type == ChunkType.QUESTION:
                structure['questions'].append(key_point)
            elif chunk.chunk_type == ChunkType.INSTRUCTION:
                structure['instructions'].append(key_point)
            elif chunk.importance_score > 0.5:
                structure['facts'].append(key_point)

        # Build compact output
        lines = []

        if structure['facts']:
            lines.append(f"FACTS:[{';'.join(structure['facts'][:10])}]")
        if structure['questions']:
            lines.append(f"QUES:[{';'.join(structure['questions'][:5])}]")
        if structure['instructions']:
            lines.append(f"INST:[{';'.join(structure['instructions'][:5])}]")
        if structure['topics']:
            lines.append(f"TOPICS:[{','.join(structure['topics'])}]")
        if structure['entities']:
            lines.append(f"ENTS:[{','.join(list(structure['entities'])[:10])}]")

        return '\n'.join(lines)

    def _to_fact(self, text: str) -> str:
        """Convert text to a compact fact representation"""
        # Remove articles and common words
        text = re.sub(r'\b(the|a|an|is|are|was|were|be|been|being)\b', '', text, flags=re.I)
        # Collapse whitespace
        text = re.sub(r'\s+', ' ', text).strip()
        # Truncate
        words = text.split()[:15]
        return ' '.join(words)


class ContextCompressor:
    """
    Main compressor class that orchestrates compression.

    Uses different strategies based on compression level.
    Designed to create LLM-readable compressed context.
    """

    def __init__(self):
        self.token_estimator = TokenEstimator()
        self.chunker = SemanticChunker(self.token_estimator)

        # Strategy mapping
        self.strategies = {
            CompressionLevel.MINIMAL: ExtractiveCompression(0.2),
            CompressionLevel.MODERATE: ExtractiveCompression(0.4),
            CompressionLevel.AGGRESSIVE: AbstractiveCompression(),
            CompressionLevel.EXTREME: StructuredCompression(),
        }

    def compress(self, text: str,
                level: CompressionLevel = CompressionLevel.MODERATE) -> CompressionResult:
        """
        Compress text at specified level.

        Returns compressed text with metadata.
        """
        if not text.strip():
            return CompressionResult(
                compressed_text="",
                original_tokens=0,
                compressed_tokens=0,
                compression_ratio=1.0,
                original_hash=hashlib.sha256(b"").hexdigest(),
                compression_level=level
            )

        # Calculate original stats
        original_estimate = self.token_estimator.estimate(text)
        original_hash = hashlib.sha256(text.encode()).hexdigest()

        # Chunk the text
        chunks = self.chunker.chunk_text(text)

        # Merge small chunks
        chunks = self.chunker.merge_related_chunks(chunks)

        # Apply compression strategy
        strategy = self.strategies[level]
        compressed_text = strategy.compress(chunks)

        # Add metadata header
        header = self._create_header(chunks, level)
        full_compressed = f"{header}\n{compressed_text}"

        # Calculate compressed stats
        compressed_estimate = self.token_estimator.estimate(full_compressed)

        return CompressionResult(
            compressed_text=full_compressed,
            original_tokens=original_estimate.token_count,
            compressed_tokens=compressed_estimate.token_count,
            compression_ratio=original_estimate.token_count / max(compressed_estimate.token_count, 1),
            original_hash=original_hash,
            compression_level=level,
            metadata={
                'chunk_count': len(chunks),
                'topics': list(set(t for c in chunks for t in c.topics)),
                'entities': list(set(e for c in chunks for e in c.entities))[:20],
            }
        )

    def compress_conversation(self, messages: List[Dict[str, Any]],
                             level: CompressionLevel = CompressionLevel.MODERATE) -> CompressionResult:
        """
        Compress a conversation (list of messages).

        Preserves conversation structure while compressing.
        """
        if not messages:
            return self.compress("", level)

        # Chunk conversation
        chunks = self.chunker.chunk_conversation(messages)
        chunks = self.chunker.merge_related_chunks(chunks)

        # Calculate original tokens
        original_text = '\n'.join(m.get('content', '') for m in messages)
        original_estimate = self.token_estimator.estimate(original_text)
        original_hash = hashlib.sha256(original_text.encode()).hexdigest()

        # Apply compression
        strategy = self.strategies[level]
        compressed_text = strategy.compress(chunks)

        # Add conversation-specific header
        header = self._create_conversation_header(messages, chunks, level)
        full_compressed = f"{header}\n{compressed_text}"

        compressed_estimate = self.token_estimator.estimate(full_compressed)

        return CompressionResult(
            compressed_text=full_compressed,
            original_tokens=original_estimate.token_count,
            compressed_tokens=compressed_estimate.token_count,
            compression_ratio=original_estimate.token_count / max(compressed_estimate.token_count, 1),
            original_hash=original_hash,
            compression_level=level,
            metadata={
                'message_count': len(messages),
                'chunk_count': len(chunks),
                'topics': list(set(t for c in chunks for t in c.topics)),
            }
        )

    def _create_header(self, chunks: List[SemanticChunk],
                      level: CompressionLevel) -> str:
        """Create metadata header for compressed content"""
        topics = list(set(t for c in chunks for t in c.topics))
        timestamp = datetime.utcnow().isoformat()[:16]

        return f"[CTX|L{level.value}|T:{timestamp}|TOPICS:{','.join(topics[:5])}]"

    def _create_conversation_header(self, messages: List[Dict[str, Any]],
                                   chunks: List[SemanticChunk],
                                   level: CompressionLevel) -> str:
        """Create header for compressed conversation"""
        topics = list(set(t for c in chunks for t in c.topics))
        timestamp = datetime.utcnow().isoformat()[:16]
        msg_count = len(messages)

        return f"[CONV|L{level.value}|T:{timestamp}|M:{msg_count}|TOPICS:{','.join(topics[:5])}]"

    def decompress_hint(self, compressed: CompressionResult) -> str:
        """
        Generate a hint for the LLM on how to interpret compressed context.

        This helps the LLM "untangle" the compressed format.
        """
        hints = {
            CompressionLevel.MINIMAL: """
This context uses minimal compression. Format:
- [S] = Statement/fact
- [Q] = Question
- [A] = Answer
- [I] = Instruction
Read as normal text with type markers.
""",
            CompressionLevel.MODERATE: """
Moderately compressed context. Format:
- [S/Q/A/I] markers indicate content type
- Filler words removed, core meaning preserved
- Read markers as context hints
""",
            CompressionLevel.AGGRESSIVE: """
Aggressively compressed context. Format:
- Q:...→A:... = Question and answer pair
- •... = Key statement
- →... = Instruction
- [TOPICS:...] = Main themes
- [ENTITIES:...] = Key names/things
Expand mentally from these key points.
""",
            CompressionLevel.EXTREME: """
Extremely compressed structured context. Format:
- FACTS:[...] = Key facts, semicolon-separated
- QUES:[...] = Questions discussed
- INST:[...] = Instructions given
- TOPICS:[...] = Main themes
- ENTS:[...] = Key entities
Reconstruct full meaning from structure.
""",
        }

        return hints.get(compressed.compression_level, "Standard format.")


# Convenience function
def compress_text(text: str, level: str = "moderate") -> Tuple[str, int]:
    """
    Quick compression function.

    Returns (compressed_text, token_count).
    """
    level_map = {
        "minimal": CompressionLevel.MINIMAL,
        "moderate": CompressionLevel.MODERATE,
        "aggressive": CompressionLevel.AGGRESSIVE,
        "extreme": CompressionLevel.EXTREME,
    }

    compressor = ContextCompressor()
    result = compressor.compress(text, level_map.get(level, CompressionLevel.MODERATE))

    return result.compressed_text, result.compressed_tokens
