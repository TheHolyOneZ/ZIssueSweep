import type { RangeField } from "./RangeField";
import type { RangeOp } from "./RangeOp";

export type RangeFilter = { field: RangeField, op: RangeOp, value: number, };
