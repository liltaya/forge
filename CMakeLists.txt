cmake_minimum_required(VERSION 3.22)

project(
    Forge
    VERSION 0.1.0
    DESCRIPTION "Simulation engine for a virtual forging cell"
    LANGUAGES CXX
)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)
set(CMAKE_POSITION_INDEPENDENT_CODE ON)

if(NOT CMAKE_BUILD_TYPE)
    set(CMAKE_BUILD_TYPE Release)
endif()

option(ENABLE_SANITIZERS "Enable AddressSanitizer and UBSan" OFF)
option(FORGE_PYTHON "Build the Python module" OFF)

include(CTest)

if(EMSCRIPTEN)
    add_compile_options(-fwasm-exceptions)
    add_link_options(-fwasm-exceptions -sALLOW_MEMORY_GROWTH -sSTACK_SIZE=1MB)
endif()

add_subdirectory(engine)

if(FORGE_PYTHON OR EMSCRIPTEN)
    add_subdirectory(bindings)
endif()
