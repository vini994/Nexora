import { Inject, Injectable } from '@nestjs/common';
import { metrics, trace, type Counter, type Histogram, type Tracer } from '@opentelemetry/api';
import { APP_ENV_TOKEN, type AppEnv } from '@nexora/config';

@Injectable()
export class TelemetryService {
  private readonly serviceName: string;

  constructor(@Inject(APP_ENV_TOKEN) env: AppEnv) {
    this.serviceName = env.SERVICE_NAME;
  }

  getTracer(name = this.serviceName): Tracer {
    return trace.getTracer(name);
  }

  createCounter(name: string, description?: string): Counter {
    return metrics.getMeter(this.serviceName).createCounter(name, { description });
  }

  createHistogram(name: string, description?: string): Histogram {
    return metrics.getMeter(this.serviceName).createHistogram(name, { description });
  }
}
