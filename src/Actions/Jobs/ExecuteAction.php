<?php

namespace Lathe\Actions\Jobs;

use Illuminate\Bus\Batchable;
use Illuminate\Bus\Queueable;
use Illuminate\Contracts\Queue\ShouldQueue;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Queue\InteractsWithQueue;
use Lathe\ActionEvents\ActionEvent;
use Lathe\ActionEvents\ActionEventRecorder;
use Lathe\Actions\ActionDispatcher;
use Lathe\Actions\ActionFields;
use Lathe\Actions\BulkRun;
use Lathe\Enums\ActionEventStatus;
use Lathe\Http\Requests\LatheRequest;
use Lathe\Lathe;
use Lathe\Query\Selection;
use Lathe\Query\SelectionResolver;
use Lathe\Support\IsolatesJobContext;
use Lathe\Support\JobContext;
use Throwable;

/**
 * One chunk of a queued action run: the rows the planner permitted, handled together in one
 * transaction. It skips once the run is cancelled.
 */
class ExecuteAction implements ShouldQueue
{
    use Batchable, InteractsWithQueue, IsolatesJobContext, Queueable;

    /** Seconds the job may run; the action's $timeout. */
    public ?int $timeout = null;

    /** Attempts the job gets; the action's $tries. */
    public ?int $tries = null;

    /**
     * @param  class-string<\Lathe\Resources\Resource>  $resource
     * @param  array<string, mixed>  $selection  Selection::toArray() of the run
     * @param  list<int|string>  $keys  the chunk's rows
     * @param  array<string, mixed>  $fields  the validated action fields
     */
    public function __construct(
        public string $bulkRunId,
        public JobContext $context,
        public string $resource,
        public array $selection,
        public array $keys,
        public string $action,
        public array $fields,
    ) {
        //
    }

    public function handle(ActionDispatcher $dispatcher): void
    {
        $batch = $this->batch();

        if ($batch === null || $batch->cancelled()) {
            return;
        }

        $request = PlanBulkRun::requestFor($this->context, $this->resource);

        try {
            $action = PlanBulkRun::actionFor($request, $this->resource, $this->action, Selection::fromArray($this->selection)->lens);
            $batchId = $action->recordsActionEvents() ? $batch->id : null;
            $action->withActionBatchId($batchId);
            $resolver = new SelectionResolver($this->resource::make(), $request, PlanBulkRun::chunkSelection($this->selection, $this->keys));
            $models = new Collection($resolver->lazy(200)->all());

            if ($models->isEmpty()) {
                return;
            }

            $before = $batchId === null ? [] : $models->mapWithKeys(fn (Model $model) => [ActionEvent::keyOf($model) => $model->getAttributes()])->all();

            // A throw reaches the worker, which retries the chunk or, after its last attempt, calls failed().
            $dispatcher->runQueuedChunk($action, new ActionFields($this->fields), $models, $batchId);

            if ($batchId !== null) {
                app(ActionEventRecorder::class)->forActionChanges($batchId, $models, $before, $this->resource);
            }

            BulkRun::addCounts($this->bulkRunId, $models->count());
        } finally {
            app()->forgetInstance(LatheRequest::class);
        }
    }

    /**
     * The queue gave up on the chunk: its last attempt threw, timed out or lost its worker,
     * whatever the action's $tries or the worker's --tries. Only now do its rows count as failed.
     */
    public function failed(?Throwable $exception): void
    {
        BulkRun::addCounts($this->bulkRunId, count($this->keys), count($this->keys));

        // A timeout or a lost worker leaves the chunk's events open; a throw has marked them already.
        $batch = $this->batch();

        if ($batch !== null) {
            Lathe::actionEventModel()::forBatch($batch->id)
                ->where('actionable_type', $this->resource::newModel()->getMorphClass())
                ->whereIn('actionable_id', array_map(fn (int|string $key) => (string) $key, $this->keys))
                ->whereIn('status', [ActionEventStatus::Waiting->value, ActionEventStatus::Running->value])
                ->update(['status' => ActionEventStatus::Failed->value, 'exception' => $exception === null ? null : mb_scrub($exception->getMessage(), 'UTF-8'), 'updated_at' => now()]);
        }
    }
}
