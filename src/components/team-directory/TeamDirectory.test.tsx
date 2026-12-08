import { afterEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { TeamDirectory } from "./TeamDirectory";
import type { DirectoryMember } from "./directory";

const member: DirectoryMember = {
  id: "member-1",
  display_name: "Alex Morgan",
  email: "alex@company.com",
  avatar_url: null,
  job_title: "Product Designer",
  status: "online",
  created_at: "2026-11-03T12:00:00.000Z",
  department: "Design",
};

function renderDirectory(
  overrides: Partial<React.ComponentProps<typeof TeamDirectory>> = {},
) {
  const props: React.ComponentProps<typeof TeamDirectory> = {
    members: [member],
    loading: false,
    error: null,
    canInvite: true,
    messagingMemberId: null,
    onRetry: vi.fn(),
    onInvite: vi.fn(),
    onView: vi.fn(),
    onMessage: vi.fn(),
    onManage: vi.fn(),
    onCopyEmail: vi.fn(),
    ...overrides,
  };

  render(<TeamDirectory {...props} />);
  return props;
}

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("TeamDirectory", () => {
  it("preserves member actions and exposes accessible view controls", () => {
    const props = renderDirectory();

    fireEvent.click(
      screen.getByRole("button", { name: "View Alex Morgan's profile" }),
    );
    expect(props.onView).toHaveBeenCalledWith(member);

    fireEvent.click(
      screen.getByRole("button", { name: "Message Alex Morgan" }),
    );
    expect(props.onMessage).toHaveBeenCalledWith(member);

    fireEvent.click(screen.getByRole("button", { name: "List view" }));
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: /Name/ })).toHaveAttribute(
      "aria-sort",
      "ascending",
    );

    const statusBadge = screen.getByText("online", { exact: true });
    expect(statusBadge).toHaveClass("rounded-full", "border");
  });

  it("falls back safely when member identity fields are blank", () => {
    renderDirectory({
      members: [{ ...member, display_name: "  ", email: " ", job_title: null }],
    });

    expect(screen.getByText("Unnamed teammate")).toBeInTheDocument();
    expect(screen.getByText("No email available")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "View Unnamed teammate's profile" }),
    ).toBeInTheDocument();
  });

  it("keeps view switching functional when browser storage is unavailable", () => {
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("Storage blocked");
    });

    renderDirectory();
    fireEvent.click(screen.getByRole("button", { name: "List view" }));

    expect(screen.getByRole("table")).toBeInTheDocument();
  });

  it("renders actionable empty and error fallback states", () => {
    const onInvite = vi.fn();
    const { unmount } = render(
      <TeamDirectory
        members={[]}
        loading={false}
        canInvite
        onRetry={vi.fn()}
        onInvite={onInvite}
        onView={vi.fn()}
        onMessage={vi.fn()}
        onManage={vi.fn()}
        onCopyEmail={vi.fn()}
      />,
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Your team directory is empty",
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Invite first member" }),
    );
    expect(onInvite).toHaveBeenCalledOnce();

    unmount();
    const onRetry = vi.fn();
    render(
      <TeamDirectory
        members={[]}
        loading={false}
        error=" "
        canInvite={false}
        onRetry={onRetry}
        onInvite={vi.fn()}
        onView={vi.fn()}
        onMessage={vi.fn()}
        onManage={vi.fn()}
        onCopyEmail={vi.fn()}
      />,
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "An unexpected error occurred",
    );
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledOnce();
  });
});
