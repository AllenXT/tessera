import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { CaptionText } from "@/components/caption";

describe("CaptionText", () => {
  it("links hashtags and mentions and keeps the rest as text", () => {
    render(
      <MemoryRouter>
        <p data-testid="c">
          <CaptionText text="Dinner with @Ana.Cooks #Food, yum" />
        </p>
      </MemoryRouter>,
    );
    expect(screen.getByRole("link", { name: "@Ana.Cooks" })).toHaveAttribute(
      "href",
      "/u/ana.cooks",
    );
    expect(screen.getByRole("link", { name: "#Food" })).toHaveAttribute("href", "/tags/food");
    expect(screen.getByTestId("c")).toHaveTextContent("Dinner with @Ana.Cooks #Food, yum");
  });
});
