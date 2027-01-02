"""The rich text document format of SPEC 4.5: a strict subset of Tiptap's JSON.

Anything outside this schema is rejected, so the server never stores markup a client could be
tricked into rendering.
"""

from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from app.schemas.views import Color


class _Node(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


def _optional() -> Any:
    """An optional part that stays absent in output, as in the document the client sent."""
    return Field(default=None, exclude_if=lambda value: value is None)


class PlainMark(_Node):
    type: Literal["bold", "italic", "underline", "strike"]


class ColorAttrs(_Node):
    color: Color


class ColorMark(_Node):
    type: Literal["textColor", "highlight"]
    attrs: ColorAttrs


class LinkAttrs(_Node):
    href: Annotated[str, StringConstraints(max_length=2048, pattern=r"^https?://[^\s/?#]\S*$")]


class LinkMark(_Node):
    type: Literal["link"]
    attrs: LinkAttrs


Mark = Annotated[PlainMark | ColorMark | LinkMark, Field(discriminator="type")]


class Text(_Node):
    type: Literal["text"]
    text: str = Field(min_length=1)
    marks: list[Mark] | None = _optional()


class HardBreak(_Node):
    type: Literal["hardBreak"]


Inline = Annotated[Text | HardBreak, Field(discriminator="type")]


class Paragraph(_Node):
    type: Literal["paragraph"]
    content: list[Inline] | None = _optional()


class HeadingAttrs(_Node):
    level: Literal[1, 2]


class Heading(_Node):
    type: Literal["heading"]
    attrs: HeadingAttrs
    content: list[Inline] | None = _optional()


MAX_LIST_DEPTH = 3


class ListItem(_Node):
    """A paragraph, optionally followed by one nested list."""

    type: Literal["listItem"]
    content: list[ItemPart] = Field(min_length=1, max_length=2)

    @model_validator(mode="after")
    def _paragraph_then_list(self) -> ListItem:
        first, *rest = self.content
        if not isinstance(first, Paragraph) or any(isinstance(n, Paragraph) for n in rest):
            raise ValueError("a list item is a paragraph and at most one nested list")
        return self


class BulletList(_Node):
    type: Literal["bulletList"]
    content: list[ListItem] = Field(min_length=1)


class OrderedListAttrs(_Node):
    start: int = Field(ge=0, le=1_000_000)


class OrderedList(_Node):
    type: Literal["orderedList"]
    attrs: OrderedListAttrs
    content: list[ListItem] = Field(min_length=1)


class TaskAttrs(_Node):
    checked: bool


class TaskItem(ListItem):
    type: Literal["taskItem"]  # pyright: ignore[reportIncompatibleVariableOverride]
    attrs: TaskAttrs


class TaskList(_Node):
    type: Literal["taskList"]
    content: list[TaskItem] = Field(min_length=1)


AnyList = BulletList | OrderedList | TaskList
ItemPart = Annotated[Paragraph | AnyList, Field(discriminator="type")]
ListItem.model_rebuild()
TaskItem.model_rebuild()

Block = Annotated[Paragraph | Heading | AnyList, Field(discriminator="type")]


def _depth(node: AnyList) -> int:
    nested = [n for item in node.content for n in item.content[1:] if not isinstance(n, Paragraph)]
    return 1 + max((_depth(n) for n in nested), default=0)


class RichDoc(_Node):
    type: Literal["doc"]
    content: list[Block] = []

    @model_validator(mode="after")
    def _shallow_lists(self) -> RichDoc:
        for block in self.content:
            if isinstance(block, AnyList) and _depth(block) > MAX_LIST_DEPTH:
                raise ValueError(f"lists nest at most {MAX_LIST_DEPTH} levels")
        return self


MAX_CONTENT_CHARS = 100_000


def empty_doc() -> RichDoc:
    return RichDoc(type="doc", content=[])


def _inline_text(content: list[Inline] | None) -> str:
    return "".join(node.text if isinstance(node, Text) else "\n" for node in content or [])


def _list_lines(node: AnyList, indent: str) -> list[str]:
    lines: list[str] = []
    for n, item in enumerate(node.content):
        if isinstance(node, OrderedList):
            marker = f"{node.attrs.start + n}. "
        elif isinstance(item, TaskItem):
            marker = "- [x] " if item.attrs.checked else "- [ ] "
        else:
            marker = "- "
        for part in item.content:
            if isinstance(part, Paragraph):
                lines.append(indent + marker + _inline_text(part.content))
            else:
                lines.extend(_list_lines(part, indent + "  "))
    return lines


def plain_text(doc: RichDoc) -> str:
    """Blocks become lines, list items lines with a marker, hard breaks line breaks; marks go."""
    lines: list[str] = []
    for block in doc.content:
        if isinstance(block, AnyList):
            lines.extend(_list_lines(block, ""))
        else:
            lines.append(_inline_text(block.content))
    return "\n".join(lines)


def from_plain_text(text: str) -> RichDoc:
    content: list[Block] = [
        Paragraph(type="paragraph", content=[Text(type="text", text=line)] if line else None)
        for line in text.split("\n")
    ]
    return RichDoc(type="doc", content=content if text else [])
