import { describe, expect, it, vi } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import { z } from "zod";
import { renderUI } from "../test/render";
import { applyServerErrors, Form, FormError, FormField, FormSubmit, useZodForm } from "./form";
import { Input } from "./input";

const schema = z.object({
  title: z.string().min(3, "Give the class a title (3+ characters)."),
  email: z.email("Enter a valid email."),
});

type Values = z.infer<typeof schema>;

function TestForm({ onSubmit, server }: { onSubmit: (v: Values) => void; server?: Record<string, string[]> }) {
  const form = useZodForm(schema, { defaultValues: { title: "", email: "" } });
  return (
    <Form
      form={form}
      onSubmit={(values) => {
        if (server) applyServerErrors(form, server, "Couldn't save the class.");
        else onSubmit(values);
      }}
    >
      <FormError />
      <FormField control={form.control} name="title" label="Title" required hint="Shown to students">
        {(field) => <Input {...field} />}
      </FormField>
      <FormField control={form.control} name="email" label="Email">
        {(field) => <Input type="email" {...field} />}
      </FormField>
      <FormSubmit>Save class</FormSubmit>
    </Form>
  );
}

describe("Form", () => {
  it("shows zod errors inline with aria-invalid and aria-describedby on submit", async () => {
    const onSubmit = vi.fn();
    const { user } = renderUI(<TestForm onSubmit={onSubmit} />);
    await user.click(screen.getByRole("button", { name: "Save class" }));

    const title = await screen.findByRole("textbox", { name: /Title/ });
    expect(title).toHaveAttribute("aria-invalid", "true");
    const error = screen.getByText("Give the class a title (3+ characters).");
    expect(title.getAttribute("aria-describedby")?.split(" ")).toContain(error.id);
    expect(title).toHaveAccessibleDescription(/Shown to students.*Give the class a title/);
    expect(screen.getByText("Enter a valid email.")).toBeInTheDocument();
    expect(onSubmit).not.toHaveBeenCalled();
    // first invalid field is focused
    expect(title).toHaveFocus();
  });

  it("submits valid values", async () => {
    const onSubmit = vi.fn();
    const { user } = renderUI(<TestForm onSubmit={onSubmit} />);
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Graphs II");
    await user.type(screen.getByRole("textbox", { name: /Email/ }), "priya@example.com");
    await user.click(screen.getByRole("button", { name: "Save class" }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith({ title: "Graphs II", email: "priya@example.com" }));
  });

  it("applyServerErrors shows server fieldErrors and a form-level message", async () => {
    const { user } = renderUI(<TestForm onSubmit={vi.fn()} server={{ title: ["A class with this title already exists."] }} />);
    await user.type(screen.getByRole("textbox", { name: /Title/ }), "Graphs II");
    await user.type(screen.getByRole("textbox", { name: /Email/ }), "priya@example.com");
    await user.click(screen.getByRole("button", { name: "Save class" }));

    expect(await screen.findByText("A class with this title already exists.")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: /Title/ })).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByText("Couldn't save the class.")).toBeInTheDocument();
  });
});
