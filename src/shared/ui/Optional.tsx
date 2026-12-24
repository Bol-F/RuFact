"use client";

import { Component, type ReactNode } from "react";

/** Leaves out a part of the page whose file was lost on the way. Without this, React would put an error in place of the whole page. */
export class Optional extends Component<{ children: ReactNode }, { lost: boolean }> {
  state = { lost: false };
  static getDerivedStateFromError() { return { lost: true }; }
  render() { return this.state.lost ? null : this.props.children; }
}
