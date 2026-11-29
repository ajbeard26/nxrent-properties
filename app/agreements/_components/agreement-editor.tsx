"use client";

import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import Placeholder from "@tiptap/extension-placeholder";
import { Table } from "@tiptap/extension-table";
import { TableRow } from "@tiptap/extension-table-row";
import { TableCell } from "@tiptap/extension-table-cell";
import { TableHeader } from "@tiptap/extension-table-header";
import { useEffect } from "react";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  List,
  ListOrdered,
  Heading2,
  Table as TableIcon,
  Minus,
  PenLine,
  CalendarDays,
} from "lucide-react";
import {
  AGREEMENT_MERGE_TAGS,
  AGREEMENT_MERGE_TAG_GROUPS,
  AGREEMENT_MERGE_TAG_LABELS,
  mergeTagToken,
  type AgreementMergeTag,
} from "@/lib/agreements/merge-tags";
import { AgreementSignField } from "./agreement-sign-field";

type Props = {
  valueHtml: string;
  onChange: (html: string) => void;
  editable?: boolean;
  placeholder?: string;
};

function ToolbarBtn({
  active,
  onClick,
  label,
  children,
}: {
  active?: boolean;
  onClick: () => void;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      onClick={onClick}
      className={`inline-flex h-8 w-8 items-center justify-center rounded-lg border text-slate-600 transition ${
        active ? "border-blue-300 bg-blue-50 text-blue-800" : "border-transparent hover:border-slate-200 hover:bg-slate-50"
      }`}
    >
      {children}
    </button>
  );
}

export function AgreementEditor({ valueHtml, onChange, editable = true, placeholder }: Props) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3] },
      }),
      Underline,
      Placeholder.configure({
        placeholder: placeholder || "Write agreement terms… Use merge tags for renter and salon fields.",
      }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      AgreementSignField,
    ],
    content: valueHtml || "<p></p>",
    editable,
    immediatelyRender: false,
    onUpdate: ({ editor: ed }) => {
      onChange(ed.getHTML());
    },
    editorProps: {
      attributes: {
        class:
          "agreement-editor-prose prose prose-slate max-w-none min-h-[320px] px-4 py-3 text-[14px] leading-7 focus:outline-none [&_table]:w-full [&_td]:border [&_td]:border-slate-200 [&_td]:px-2 [&_td]:py-1 [&_th]:border [&_th]:border-slate-200 [&_th]:bg-slate-50 [&_th]:px-2 [&_th]:py-1",
      },
    },
  });

  useEffect(() => {
    if (!editor) return;
    editor.setEditable(editable);
  }, [editor, editable]);

  useEffect(() => {
    if (!editor) return;
    const current = editor.getHTML();
    if (valueHtml && valueHtml !== current) {
      editor.commands.setContent(valueHtml, { emitUpdate: false });
    }
  }, [editor, valueHtml]);

  function insertTag(tag: AgreementMergeTag) {
    editor?.chain().focus().insertContent(mergeTagToken(tag)).run();
  }

  if (!editor) {
    return <div className="min-h-[320px] rounded-xl border border-slate-200 bg-slate-50" />;
  }

  return (
    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
      {editable ? (
        <>
          <div className="flex flex-wrap items-center gap-1 border-b border-slate-100 bg-slate-50/80 px-2 py-1.5">
          <ToolbarBtn label="Bold" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>
            <Bold className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Italic"
            active={editor.isActive("italic")}
            onClick={() => editor.chain().focus().toggleItalic().run()}
          >
            <Italic className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Underline"
            active={editor.isActive("underline")}
            onClick={() => editor.chain().focus().toggleUnderline().run()}
          >
            <UnderlineIcon className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Heading"
            active={editor.isActive("heading", { level: 2 })}
            onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()}
          >
            <Heading2 className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Bullet list"
            active={editor.isActive("bulletList")}
            onClick={() => editor.chain().focus().toggleBulletList().run()}
          >
            <List className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Numbered list"
            active={editor.isActive("orderedList")}
            onClick={() => editor.chain().focus().toggleOrderedList().run()}
          >
            <ListOrdered className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Insert table"
            onClick={() =>
              editor.chain().focus().insertTable({ rows: 2, cols: 2, withHeaderRow: true }).run()
            }
          >
            <TableIcon className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn label="Horizontal rule / page break" onClick={() => editor.chain().focus().setHorizontalRule().run()}>
            <Minus className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <div className="mx-1 h-5 w-px bg-slate-200" />
          <select
            className="h-8 max-w-[200px] rounded-lg border border-slate-200 bg-white px-2 text-[12px]"
            defaultValue=""
            onChange={(e) => {
              const tag = e.target.value as AgreementMergeTag;
              if (tag) insertTag(tag);
              e.target.value = "";
            }}
          >
            <option value="">Insert merge tag…</option>
            {AGREEMENT_MERGE_TAGS.map((tag) => (
              <option key={tag} value={tag}>
                {AGREEMENT_MERGE_TAG_LABELS[tag]} ({mergeTagToken(tag)})
              </option>
            ))}
          </select>
          <div className="mx-1 h-5 w-px bg-slate-200" />
          <ToolbarBtn
            label="Renter signature"
            onClick={() =>
              editor.chain().focus().insertAgreementSignField({ role: "RENTER", fieldType: "signature" }).run()
            }
          >
            <PenLine className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Owner signature"
            onClick={() =>
              editor.chain().focus().insertAgreementSignField({ role: "OWNER", fieldType: "signature" }).run()
            }
          >
            <PenLine className="h-3.5 w-3.5 text-blue-700" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Renter date"
            onClick={() =>
              editor.chain().focus().insertAgreementSignField({ role: "RENTER", fieldType: "date" }).run()
            }
          >
            <CalendarDays className="h-3.5 w-3.5" />
          </ToolbarBtn>
          <ToolbarBtn
            label="Owner date"
            onClick={() =>
              editor.chain().focus().insertAgreementSignField({ role: "OWNER", fieldType: "date" }).run()
            }
          >
            <CalendarDays className="h-3.5 w-3.5 text-blue-700" />
          </ToolbarBtn>
          <select
            className="h-8 max-w-[180px] rounded-lg border border-blue-200 bg-blue-50/80 px-2 text-[12px] text-blue-900"
            defaultValue=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === "renter-sig")
                editor.chain().focus().insertAgreementSignField({ role: "RENTER", fieldType: "signature" }).run();
              if (v === "owner-sig")
                editor.chain().focus().insertAgreementSignField({ role: "OWNER", fieldType: "signature" }).run();
              if (v === "renter-date")
                editor.chain().focus().insertAgreementSignField({ role: "RENTER", fieldType: "date" }).run();
              if (v === "owner-date")
                editor.chain().focus().insertAgreementSignField({ role: "OWNER", fieldType: "date" }).run();
              e.target.value = "";
            }}
          >
            <option value="">Insert sign field…</option>
            <option value="renter-sig">Renter signature</option>
            <option value="owner-sig">Owner signature</option>
            <option value="renter-date">Renter date signed</option>
            <option value="owner-date">Owner date signed</option>
          </select>
          </div>
          <div className="border-b border-slate-100 bg-blue-50/40 px-3 py-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-bold text-slate-800">Quick merge fields</p>
              <p className="mt-0.5 text-[11px] text-slate-500">
                Click a field to insert it. NXRENT fills it when you assign a renter.
              </p>
            </div>
            <code className="rounded-md border border-blue-100 bg-white px-2 py-1 text-[10px] text-blue-700">
              {"{{field_name}}"}
            </code>
          </div>
          <div className="mt-2 grid gap-2 lg:grid-cols-3">
            {AGREEMENT_MERGE_TAG_GROUPS.map((group) => (
              <div key={group.label} className="rounded-lg border border-slate-200 bg-white p-2">
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.08em] text-slate-400">
                  {group.label}
                </p>
                <div className="flex flex-wrap gap-1">
                  {group.tags.map((tag) => (
                    <button
                      key={tag}
                      type="button"
                      title={mergeTagToken(tag)}
                      onClick={() => insertTag(tag)}
                      className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1 text-[11px] font-semibold text-slate-700 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-800"
                    >
                      + {AGREEMENT_MERGE_TAG_LABELS[tag]}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
          </div>
        </>
      ) : null}
      <EditorContent editor={editor} />
      <style>{`
        .agreement-editor-prose .nx-agreement-field,
        .nx-agreement-field {
          display: inline-flex;
          align-items: center;
          gap: 0.35rem;
          margin: 0 0.15rem;
          padding: 0.15rem 0.55rem;
          border-radius: 999px;
          border: 1px solid #99f6e4;
          background: #f0fdfa;
          color: #115e59;
          font-size: 12px;
          font-weight: 700;
          line-height: 1.4;
          vertical-align: baseline;
          white-space: nowrap;
        }
        .nx-agreement-field--mine {
          border-color: #fbbf24;
          background: #fffbeb;
          color: #1d4ed8;
        }
        .nx-agreement-field--wait {
          border-color: #e7e5e4;
          background: #fafaf9;
          color: #78716c;
        }
        .nx-agreement-field--done {
          flex-direction: column;
          align-items: flex-start;
          border-radius: 0.75rem;
          border-color: #a7f3d0;
          background: #ecfdf5;
          color: #065f46;
          white-space: normal;
          max-width: 16rem;
        }
        .nx-agreement-field__ink {
          max-width: 12rem;
          max-height: 3.5rem;
          object-fit: contain;
        }
        .nx-agreement-field__name { font-size: 13px; }
        .nx-agreement-field__when {
          font-size: 11px;
          font-weight: 600;
          color: #047857;
        }
      `}</style>
    </div>
  );
}
