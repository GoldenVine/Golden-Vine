import { useEffect } from "react";

// Stops browsers remembering and suggesting what was typed before (names,
// emails, prices) on the shared studio iPad. Applies to every text box on the
// page, including ones that appear later.
export function useNoAutofill() {
  useEffect(() => {
    const apply = (root: ParentNode) => {
      root.querySelectorAll("form").forEach((form) => form.setAttribute("autocomplete", "off"));
      root.querySelectorAll("input, textarea").forEach((field) => {
        const input = field as HTMLInputElement;
        if (["checkbox", "radio", "file", "hidden", "submit", "button"].includes(input.type)) return;
        input.setAttribute("autocomplete", input.type === "password" ? "new-password" : "off");
        input.setAttribute("autocorrect", "off");
        input.setAttribute("autocapitalize", input.type === "email" || input.inputMode === "email" ? "off" : input.getAttribute("autocapitalize") || "sentences");
        input.setAttribute("data-lpignore", "true");
        input.setAttribute("data-1p-ignore", "true");
      });
    };
    apply(document);
    const observer = new MutationObserver(() => apply(document));
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, []);
}
