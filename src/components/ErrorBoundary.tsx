import { Component, type ErrorInfo, type ReactNode } from 'react';
import { ErrorScreen } from './ErrorScreen';
import { log } from '../lib/logger';

interface ErrorBoundaryProps {
  children: ReactNode;
  /** Called when the visitor presses "Try again", after the boundary resets. */
  onRetry: () => void;
}

interface ErrorBoundaryState {
  message: string | null;
}

/**
 * Catches errors thrown while rendering the page sections.
 *
 * Without a boundary React unmounts the whole tree on a render error, which
 * leaves visitors looking at an empty page with no way to recover or get in
 * touch. This shows the same error screen as a failed data load.
 *
 * (Error boundaries still have to be class components.)
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { message: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  componentDidCatch(error: unknown, info: ErrorInfo): void {
    log.error('APP', `Rendering failed: ${error instanceof Error ? error.message : String(error)}`, {
      error,
      componentStack: info.componentStack,
    });
  }

  private handleRetry = (): void => {
    this.setState({ message: null });
    this.props.onRetry();
  };

  render(): ReactNode {
    if (this.state.message !== null) {
      return <ErrorScreen error={this.state.message} onRetry={this.handleRetry} />;
    }
    return this.props.children;
  }
}
