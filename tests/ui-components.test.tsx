// @vitest-environment jsdom
// FR4, FR5: the twelve agreed components live in the shared component folder
// (components/ui) and render themed by the mapped DEMO-2 palette. The palette
// mapping itself is proven by theme-tokens.test.tsx; here we prove the
// components exist and that a primary button carries the theme's tokens.
import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";

// The twelve components (FR4), each resolved from the shared folder.
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Toaster } from "@/components/ui/sonner";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

describe("the twelve components exist and are themed by the palette (FR4, FR5)", () => {
  it("all twelve component modules export their API", () => {
    const exports = [
      Button,
      Input,
      Select,
      SelectContent,
      SelectItem,
      SelectTrigger,
      SelectValue,
      Textarea,
      Label,
      Checkbox,
      Badge,
      Dialog,
      DialogContent,
      DialogHeader,
      DialogTitle,
      DialogTrigger,
      Table,
      TableBody,
      TableCell,
      TableHead,
      TableHeader,
      TableRow,
      DropdownMenu,
      DropdownMenuContent,
      DropdownMenuItem,
      DropdownMenuTrigger,
      Toaster,
      Popover,
      PopoverContent,
      PopoverTrigger,
    ];
    for (const component of exports) {
      expect(component, "a component export is missing").toBeDefined();
    }
  });

  it("a primary button renders themed by the mapped palette", () => {
    render(<Button>Book now</Button>);
    const button = screen.getByRole("button", { name: "Book now" });
    const classes = button.className;
    // accent primary colour: bg-primary -> --primary -> --accent (#b0763b)
    expect(classes).toContain("bg-primary");
    // paper on the primary: text-primary-foreground -> --paper (#ffffff)
    expect(classes).toContain("text-primary-foreground");
    // the radius scales from the 12px theme radius (--radius)
    expect(classes).toMatch(/rounded/);
  });
});
