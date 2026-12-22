import { Component, type ErrorInfo, type ReactNode } from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, message: error?.message || 'Đã xảy ra lỗi giao diện.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('DATAHUB ErrorBoundary:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 space-y-4">
            <h1 className="font-display text-lg font-bold text-slate-900">Đã xảy ra lỗi hiển thị</h1>
            <p className="text-sm text-slate-600 break-words">{this.state.message}</p>
            <div className="form-actions">
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="btn-primary"
              >
                Tải lại trang
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
