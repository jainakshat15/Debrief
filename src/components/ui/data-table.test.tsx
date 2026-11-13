import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import { mockViewport, renderUI } from "../test/render";
import { DataTable, type ColumnDef } from "./data-table";

interface Student {
  id: string;
  name: string;
  score: number;
}

const students: Student[] = [
  { id: "s1", name: "Diya", score: 72 },
  { id: "s2", name: "Aarav", score: 91 },
  { id: "s3", name: "Kabir", score: 55 },
];

const columns: ColumnDef<Student>[] = [
  { id: "name", header: "Name", cell: (r) => r.name, sortValue: (r) => r.name },
  { id: "score", header: "Score", cell: (r) => `${r.score}%`, sortValue: (r) => r.score, align: "right" },
];

function bodyNames(): string[] {
  const rows = screen.getAllByRole("row").slice(1);
  return rows.map((r) => within(r).getAllByRole("rowheader")[0]?.textContent ?? "");
}

const originalMatchMedia = window.matchMedia;
afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("DataTable", () => {
  it("sorts by a column and reflects aria-sort", async () => {
    const { user } = renderUI(<DataTable data={students} columns={columns} getRowId={(r) => r.id} caption="Students" />);
    expect(bodyNames()).toEqual(["Diya", "Aarav", "Kabir"]);
    const scoreHeader = screen.getByRole("columnheader", { name: /score/i });
    expect(scoreHeader).toHaveAttribute("aria-sort", "none");

    await user.click(within(scoreHeader).getByRole("button"));
    expect(scoreHeader).toHaveAttribute("aria-sort", "ascending");
    expect(bodyNames()).toEqual(["Kabir", "Diya", "Aarav"]);

    await user.click(within(scoreHeader).getByRole("button"));
    expect(scoreHeader).toHaveAttribute("aria-sort", "descending");
    expect(bodyNames()).toEqual(["Aarav", "Diya", "Kabir"]);

    await user.click(within(scoreHeader).getByRole("button"));
    expect(scoreHeader).toHaveAttribute("aria-sort", "none");
    expect(bodyNames()).toEqual(["Diya", "Aarav", "Kabir"]);
  });

  it("reports sort changes without reordering in manual mode", async () => {
    const onSortChange = vi.fn();
    const { user } = renderUI(
      <DataTable data={students} columns={columns} getRowId={(r) => r.id} manualSorting onSortChange={onSortChange} />,
    );
    await user.click(within(screen.getByRole("columnheader", { name: /name/i })).getByRole("button"));
    expect(onSortChange).toHaveBeenCalledWith({ columnId: "name", direction: "asc" });
    expect(bodyNames()).toEqual(["Diya", "Aarav", "Kabir"]);
  });

  it("selects rows and all rows with an indeterminate header", async () => {
    const onSelectionChange = vi.fn();
    function Harness() {
      const [ids, setIds] = useState<string[]>([]);
      return (
        <DataTable
          data={students}
          columns={columns}
          getRowId={(r) => r.id}
          getRowLabel={(r) => r.name}
          selectable
          selectedIds={ids}
          onSelectionChange={(next) => {
            onSelectionChange(next);
            setIds(next);
          }}
          bulkActions={(rows) => <span>Bulk for {rows.length}</span>}
        />
      );
    }
    const { user } = renderUI(<Harness />);
    const all = screen.getByRole("checkbox", { name: "Select all" });
    expect(all).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("checkbox", { name: "Select Aarav" }));
    expect(onSelectionChange).toHaveBeenLastCalledWith(["s2"]);
    expect(all).toHaveAttribute("aria-checked", "mixed");
    expect(screen.getByText("1 selected")).toBeInTheDocument();
    expect(screen.getByText("Bulk for 1")).toBeInTheDocument();

    await user.click(all);
    expect(all).toHaveAttribute("aria-checked", "true");
    expect(onSelectionChange.mock.lastCall?.[0]).toEqual(expect.arrayContaining(["s1", "s2", "s3"]));

    await user.click(all);
    expect(all).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByText(/selected$/)).not.toBeInTheDocument();
  });

  it("runs a row action from the menu", async () => {
    const onArchive = vi.fn();
    const { user } = renderUI(
      <DataTable
        data={students}
        columns={columns}
        getRowId={(r) => r.id}
        getRowLabel={(r) => r.name}
        rowActions={() => [{ label: "Archive", onSelect: onArchive, tone: "danger" }]}
      />,
    );
    await user.click(screen.getByRole("button", { name: "More actions for Kabir" }));
    await user.click(await screen.findByRole("menuitem", { name: "Archive" }));
    expect(onArchive).toHaveBeenCalledWith(students[2]);
  });

  it("calls onRowClick from mouse and keyboard but not from controls", async () => {
    const onRowClick = vi.fn();
    const { user } = renderUI(
      <DataTable data={students} columns={columns} getRowId={(r) => r.id} getRowLabel={(r) => r.name} selectable onRowClick={onRowClick} />,
    );
    await user.click(screen.getByText("Diya"));
    expect(onRowClick).toHaveBeenCalledWith(students[0]);
    await user.click(screen.getByRole("checkbox", { name: "Select Kabir" }));
    expect(onRowClick).toHaveBeenCalledTimes(1);
    const row = screen.getByText("Aarav").closest("tr");
    row?.focus();
    await user.keyboard("{Enter}");
    expect(onRowClick).toHaveBeenLastCalledWith(students[1]);
  });

  it("renders empty, loading and error states", async () => {
    const onRetry = vi.fn();
    const { rerender, user } = renderUI(
      <DataTable data={[]} columns={columns} getRowId={(r: Student) => r.id} emptyState={<p>No students yet. Invite your batch.</p>} />,
    );
    expect(screen.getByText("No students yet. Invite your batch.")).toBeInTheDocument();

    rerender(<DataTable data={[]} columns={columns} getRowId={(r: Student) => r.id} loading />);
    expect(screen.getByRole("table")).toHaveAttribute("aria-busy", "true");

    rerender(<DataTable data={students} columns={columns} getRowId={(r) => r.id} error={{ title: "We couldn't load students", onRetry }} />);
    expect(screen.getByText("We couldn't load students")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /try again|retry/i }));
    expect(onRetry).toHaveBeenCalled();
  });

  it("renders stacked cards on phones with automatic labels", () => {
    mockViewport(390);
    renderUI(<DataTable data={students} columns={columns} getRowId={(r) => r.id} />);
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    const cards = screen.getAllByRole("listitem");
    expect(cards).toHaveLength(3);
    const first = cards[0];
    if (!first) throw new Error("no card");
    expect(within(first).getByText("Diya")).toBeInTheDocument();
    expect(within(first).getByText("Score")).toBeInTheDocument();
    expect(within(first).getByText("72%")).toBeInTheDocument();
  });

  it("uses mobileCard on phones and keeps selection", async () => {
    mockViewport(390);
    const { user } = renderUI(
      <DataTable
        data={students}
        columns={columns}
        getRowId={(r) => r.id}
        getRowLabel={(r) => r.name}
        selectable
        mobileCard={(r) => <p>Card for {r.name}</p>}
      />,
    );
    expect(screen.getByText("Card for Kabir")).toBeInTheDocument();
    await user.click(screen.getByRole("checkbox", { name: "Select Kabir" }));
    expect(screen.getByText("1 selected")).toBeInTheDocument();
  });
});
