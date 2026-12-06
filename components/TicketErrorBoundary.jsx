import { Component } from "react";
import { reportRenderFailure } from "../services/TicketService";
import StateView from "./ui/StateView";

export default class TicketErrorBoundary extends Component {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error, info) {
    reportRenderFailure(error, info.componentStack, this.props.screen);
  }

  render() {
    if (this.state.failed) {
      return (
        <StateView error="Ocorreu um problema ao exibir esta tela." onRetry={() => this.setState({ failed: false })} />
      );
    }
    return this.props.children;
  }
}
