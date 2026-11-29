import { Node, mergeAttributes } from "@tiptap/core";

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    agreementSignField: {
      insertAgreementSignField: (attrs: {
        fieldType: "signature" | "date";
        role: "RENTER" | "OWNER";
        label?: string;
      }) => ReturnType;
    };
  }
}

function defaultLabel(role: "RENTER" | "OWNER", fieldType: "signature" | "date") {
  const who = role === "OWNER" ? "Owner" : "Renter";
  return fieldType === "date" ? `${who} date signed` : `${who} signature`;
}

function newId() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
}

export const AgreementSignField = Node.create({
  name: "agreementSignField",
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,
  draggable: true,

  addAttributes() {
    return {
      fieldType: {
        default: "signature",
        parseHTML: (el) => {
          const v = (el.getAttribute("data-agreement-field") || "signature").toLowerCase();
          return v === "date" ? "date" : "signature";
        },
        renderHTML: (attrs) => ({ "data-agreement-field": attrs.fieldType }),
      },
      role: {
        default: "RENTER",
        parseHTML: (el) => {
          const v = (el.getAttribute("data-role") || "RENTER").toUpperCase();
          return v === "OWNER" ? "OWNER" : "RENTER";
        },
        renderHTML: (attrs) => ({ "data-role": attrs.role }),
      },
      fieldId: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-field-id"),
        renderHTML: (attrs) => (attrs.fieldId ? { "data-field-id": attrs.fieldId } : {}),
      },
      label: {
        default: "Signature",
        parseHTML: (el) => el.textContent?.trim() || "Signature",
      },
    };
  },

  parseHTML() {
    return [{ tag: "span[data-agreement-field]" }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const fieldType = (node.attrs.fieldType || "signature") as "signature" | "date";
    const role = (node.attrs.role || "RENTER") as "RENTER" | "OWNER";
    const label = node.attrs.label || defaultLabel(role, fieldType);
    const fieldId = node.attrs.fieldId || newId();
    return [
      "span",
      mergeAttributes(HTMLAttributes, {
        "data-agreement-field": fieldType,
        "data-role": role,
        "data-field-id": fieldId,
        class: "nx-agreement-field nx-agreement-field--chip",
        contenteditable: "false",
      }),
      label,
    ];
  },

  addCommands() {
    return {
      insertAgreementSignField:
        (attrs) =>
        ({ commands }) => {
          const fieldType = attrs.fieldType === "date" ? "date" : "signature";
          const role = attrs.role === "OWNER" ? "OWNER" : "RENTER";
          const label = attrs.label || defaultLabel(role, fieldType);
          return commands.insertContent({
            type: this.name,
            attrs: {
              fieldType,
              role,
              fieldId: newId(),
              label,
            },
          });
        },
    };
  },
});
