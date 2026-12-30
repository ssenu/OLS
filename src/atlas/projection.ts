import type { LngLat } from "../lib/geo";

/** 지도 좌표. 1칸은 1/3600도(약 25m)이고, 위도는 메르카토르로 편다. */
export type Point = [x: number, y: number];

const WEST = 124.5;
const NORTH = 38.75;
const CELLS = 3600;
const RADIAN = Math.PI / 180;

const stretch = (lat: number) => Math.asinh(Math.tan(lat * RADIAN)) / RADIAN;
const top = stretch(NORTH);

export const toMap = ({ lng, lat }: LngLat): Point => [(lng - WEST) * CELLS, (top - stretch(lat)) * CELLS];

export const toLngLat = ([x, y]: Point): LngLat => ({ lng: x / CELLS + WEST, lat: Math.atan(Math.sinh((top - y / CELLS) * RADIAN)) / RADIAN });
